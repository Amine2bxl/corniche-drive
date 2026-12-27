#include "Glb.h"

#include <algorithm>
#include <cmath>
#include <cstdlib>
#include <cstring>
#include <memory>
#include <string_view>
#include <utility>

namespace corniche::glb
{
namespace
{
/** What a JSON text holds. Only as much of it as glTF needs. */
struct Value
{
	enum class Kind { Nothing, Number, Text, List, Object } kind = Kind::Nothing;
	double number = 0.0;
	std::string text;
	std::vector<Value> items;
	std::vector<std::string> keys; // of an object, one for each item

	const Value* find(std::string_view name) const
	{
		for (std::size_t i = 0; i < keys.size(); ++i)
			if (keys[i] == name) return &items[i];
		return nullptr;
	}
	/** A whole number from 0 up, or `otherwise`. */
	std::size_t index(std::string_view name, std::size_t otherwise) const
	{
		const Value* value = find(name);
		return value && value->kind == Kind::Number && value->number >= 0.0 && value->number < 4.0e9 ? static_cast<std::size_t>(value->number) : otherwise;
	}
	const std::vector<Value>& list(std::string_view name) const
	{
		static const std::vector<Value> kNone;
		const Value* value = find(name);
		return value ? value->items : kNone;
	}
	std::string string(std::string_view name) const
	{
		const Value* value = find(name);
		return value ? value->text : std::string();
	}
};

class Reader
{
public:
	explicit Reader(std::string_view text) : text_(text) {}

	bool read(Value& out)
	{
		return value(out, 0) && (space(), at_ == text_.size());
	}

private:
	void space()
	{
		while (at_ < text_.size() && (text_[at_] == ' ' || text_[at_] == '\n' || text_[at_] == '\r' || text_[at_] == '\t')) ++at_;
	}
	bool take(char c)
	{
		space();
		if (at_ >= text_.size() || text_[at_] != c) return false;
		++at_;
		return true;
	}
	bool word(std::string_view expected)
	{
		if (text_.substr(at_, expected.size()) != expected) return false;
		at_ += expected.size();
		return true;
	}
	bool string(std::string& out)
	{
		if (!take('"')) return false;
		while (at_ < text_.size() && text_[at_] != '"')
		{
			// Names in our files are plain; an escaped sign is kept as it is written.
			if (text_[at_] == '\\') out += text_[at_++];
			if (at_ < text_.size()) out += text_[at_++];
		}
		return take('"');
	}
	bool value(Value& out, int depth)
	{
		space();
		if (at_ >= text_.size() || depth > 32) return false;
		const char c = text_[at_];
		if (c == '{')
		{
			++at_;
			out.kind = Value::Kind::Object;
			if (take('}')) return true;
			do
			{
				if (!string(out.keys.emplace_back()) || !take(':') || !value(out.items.emplace_back(), depth + 1)) return false;
			} while (take(','));
			return take('}');
		}
		if (c == '[')
		{
			++at_;
			out.kind = Value::Kind::List;
			if (take(']')) return true;
			do
			{
				if (!value(out.items.emplace_back(), depth + 1)) return false;
			} while (take(','));
			return take(']');
		}
		if (c == '"')
		{
			out.kind = Value::Kind::Text;
			return string(out.text);
		}
		if (c == 't' || c == 'f')
		{
			out.kind = Value::Kind::Number;
			out.number = c == 't' ? 1.0 : 0.0;
			return word(c == 't' ? "true" : "false");
		}
		if (c == 'n') return word("null");
		const std::string digits(text_.substr(at_, 40));
		char* end = nullptr;
		out.kind = Value::Kind::Number;
		out.number = std::strtod(digits.c_str(), &end);
		at_ += static_cast<std::size_t>(end - digits.c_str());
		return end != digits.c_str() && std::isfinite(out.number);
	}

	std::string_view text_;
	std::size_t at_ = 0;
};

constexpr std::size_t kNone = ~static_cast<std::size_t>(0);
constexpr std::size_t kByte = 5121, kWord = 5125, kFloat = 5126;

std::uint32_t word(std::span<const std::uint8_t> bytes, std::size_t at)
{
	std::uint32_t out;
	std::memcpy(&out, bytes.data() + at, sizeof(out));
	return out;
}

/** The numbers of one accessor, if they are of the kind asked for and lie inside the file. */
template <typename T>
bool numbers(const Value& file, std::span<const std::uint8_t> body, std::size_t index, std::size_t component, std::string_view type, std::size_t width, std::span<const T>& out)
{
	const auto& accessors = file.list("accessors");
	const auto& views = file.list("bufferViews");
	if (index >= accessors.size()) return false;
	const Value& accessor = accessors[index];
	const std::size_t view = accessor.index("bufferView", kNone), count = accessor.index("count", 0) * width;
	if (accessor.index("componentType", 0) != component || accessor.string("type") != type || view >= views.size() || views[view].find("byteStride")) return false;
	const std::size_t start = views[view].index("byteOffset", 0) + accessor.index("byteOffset", 0);
	if (start % alignof(T) != 0 || start > body.size() || count > (body.size() - start) / sizeof(T)) return false;
	out = std::span<const T>(reinterpret_cast<const T*>(body.data() + start), count);
	return true;
}
} // namespace

std::size_t Shape::triangles() const
{
	std::size_t sum = 0;
	for (const Part& part : parts) sum += part.indices.size() / 3;
	return sum;
}

std::string read(std::span<const std::uint8_t> bytes, std::vector<Shape>& out)
{
	constexpr std::uint32_t kMagic = 0x46546C67, kJson = 0x4E4F534A, kBinary = 0x004E4942;
	out.clear();
	if (bytes.size() < 28 || word(bytes, 0) != kMagic || word(bytes, 4) != 2 || word(bytes, 8) != bytes.size()) return "not a complete binary glTF 2 file";
	const std::size_t head = word(bytes, 12);
	if (word(bytes, 16) != kJson || head % 4 != 0 || head > bytes.size() - 28 || word(bytes, 24 + head) != kBinary || word(bytes, 20 + head) != bytes.size() - 28 - head) return "its two parts are not where they should be";
	const std::span<const std::uint8_t> body = bytes.subspan(28 + head);
	const auto file = std::make_unique<Value>();
	if (!Reader(std::string_view(reinterpret_cast<const char*>(bytes.data() + 20), head)).read(*file)) return "its description cannot be read";

	const auto& meshes = file->list("meshes");
	const auto& materials = file->list("materials");
	for (const Value& node : file->list("nodes"))
	{
		const std::size_t mesh = node.index("mesh", kNone);
		if (mesh == kNone) continue;
		if (mesh >= meshes.size() || node.find("rotation") || node.find("scale") || node.find("matrix")) return "an object is not simply placed";
		Shape shape;
		shape.name = node.string("name");
		const auto& place = node.list("translation");
		for (std::size_t axis = 0; axis < place.size() && axis < 3; ++axis) shape.place[axis] = static_cast<float>(place[axis].number);
		const Value* shared = nullptr;
		for (const Value& primitive : meshes[mesh].list("primitives"))
		{
			const Value* attributes = primitive.find("attributes");
			if (!attributes) return shape.name + " has no points";
			if (!shared)
			{
				shared = attributes;
				if (!numbers(*file, body, attributes->index("POSITION", kNone), kFloat, "VEC3", 3, shape.positions)) return shape.name + ": positions";
				if (!numbers(*file, body, attributes->index("NORMAL", kNone), kFloat, "VEC3", 3, shape.normals) || shape.normals.size() != shape.positions.size()) return shape.name + ": normals";
				for (int channel = 0; channel < 4; ++channel)
				{
					const std::size_t index = attributes->index("TEXCOORD_" + std::to_string(channel), kNone);
					if (index == kNone) break;
					if (!numbers(*file, body, index, kFloat, "VEC2", 2, shape.uvs.emplace_back()) || shape.uvs.back().size() != 2 * shape.points()) return shape.name + ": texture coordinates";
				}
				const std::size_t colours = attributes->index("COLOR_0", kNone);
				if (colours != kNone && (!numbers(*file, body, colours, kByte, "VEC4", 4, shape.colours) || shape.colours.size() != 4 * shape.points())) return shape.name + ": colours";
			}
			else if (attributes->index("POSITION", kNone) != shared->index("POSITION", 0)) return shape.name + ": its parts do not share their points";

			Part part;
			const std::size_t material = primitive.index("material", kNone);
			part.material = material < materials.size() ? materials[material].string("name") : std::string("None");
			if (!numbers(*file, body, primitive.index("indices", kNone), kWord, "SCALAR", 1, part.indices) || part.indices.size() % 3 != 0) return shape.name + ": triangles";
			const auto points = static_cast<std::uint32_t>(shape.points());
			if (std::ranges::any_of(part.indices, [points](std::uint32_t i) { return i >= points; })) return shape.name + ": a triangle goes outside its points";
			if (!part.indices.empty()) shape.parts.push_back(std::move(part));
		}
		if (shape.parts.empty()) return shape.name + " is empty";
		out.push_back(std::move(shape));
	}
	return out.empty() ? "no mesh in it" : std::string();
}
} // namespace corniche::glb
