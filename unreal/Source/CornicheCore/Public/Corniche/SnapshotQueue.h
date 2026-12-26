// Carries values from one thread to another without a lock: one writer, one reader. When the reader has been away too long the new value is dropped and counted,
// so the writer never waits.
#pragma once

#include <array>
#include <atomic>

namespace corniche
{
template <class T, unsigned Capacity>
class SnapshotQueue
{
public:
	static constexpr unsigned kCapacity = Capacity;

	/** Writer thread. */
	bool push(const T& value)
	{
		const unsigned h = head.load(std::memory_order_relaxed);
		if (h - tail.load(std::memory_order_acquire) >= Capacity) { lost.fetch_add(1, std::memory_order_relaxed); return false; }
		slots[h % Capacity] = value;
		head.store(h + 1, std::memory_order_release);
		return true;
	}

	/** Reader thread. Hands over everything that has arrived, oldest first. */
	template <class Receiver>
	void drain(Receiver&& receive)
	{
		unsigned t = tail.load(std::memory_order_relaxed);
		const unsigned h = head.load(std::memory_order_acquire);
		for (; t != h; ++t) receive(slots[t % Capacity]);
		tail.store(t, std::memory_order_release);
	}

	/** Reader thread. Forgets what has arrived. */
	void clear() { tail.store(head.load(std::memory_order_acquire), std::memory_order_release); }

	unsigned dropped() const { return lost.load(std::memory_order_relaxed); }

private:
	std::array<T, Capacity> slots{};
	std::atomic<unsigned> head{0};   // next slot to write, owned by the writer
	std::atomic<unsigned> tail{0};   // next slot to read, owned by the reader
	std::atomic<unsigned> lost{0};
};
} // namespace corniche
