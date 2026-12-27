// Minimal test runner: no dependency, one line per test, measured values printed so that a report can quote them.
#pragma once

#include <cmath>
#include <cstdio>
#include <cstring>
#include <vector>

namespace check
{
struct Case { const char* name; void (*body)(); };
inline std::vector<Case>& cases() { static std::vector<Case> list; return list; }
inline int& failures() { static int count = 0; return count; }
struct Register { Register(const char* name, void (*body)()) { cases().push_back({name, body}); } };

inline void fail(const char* file, int line, const char* text)
{
	++failures();
	const char* slash = std::strrchr(file, '/');
	std::printf("    FAIL %s:%d  %s\n", slash ? slash + 1 : file, line, text);
}

/** Arguments: part of a name to run only those tests, and k/n to run one share out of n (shares can run at the same time). */
inline int run(int argc, char** argv)
{
	const char* name = "";
	int share = 0, shares = 1, turn = 0;
	for (int i = 1; i < argc; ++i)
		if (std::sscanf(argv[i], "%d/%d", &share, &shares) != 2) { name = argv[i]; share = 0; shares = 1; }
	int ran = 0, broken = 0;
	for (const Case& c : cases())
	{
		if (!std::strstr(c.name, name) || turn++ % shares != share % shares) continue;
		const int before = failures();
		std::printf("%s\n", c.name);
		std::fflush(stdout);
		c.body();
		++ran;
		if (failures() != before) ++broken;
	}
	std::printf("\n%d tests, %d failed\n", ran, broken);
	return broken ? 1 : 0;
}
} // namespace check

#define CORNICHE_JOIN2(a, b) a##b
#define CORNICHE_JOIN(a, b) CORNICHE_JOIN2(a, b)
#define TEST(name) \
	static void CORNICHE_JOIN(testBody, __LINE__)(); \
	static const check::Register CORNICHE_JOIN(testCase, __LINE__){name, CORNICHE_JOIN(testBody, __LINE__)}; \
	static void CORNICHE_JOIN(testBody, __LINE__)()

#define EXPECT(condition) \
	do { if (!(condition)) check::fail(__FILE__, __LINE__, #condition); } while (false)

#define EXPECT_NEAR(value, wanted, tolerance) \
	do { \
		const double checkedValue = (value), checkedWanted = (wanted); \
		if (!(std::abs(checkedValue - checkedWanted) <= (tolerance))) { \
			char checkedText[256]; \
			std::snprintf(checkedText, sizeof checkedText, "%s = %.6g, wanted %.6g +- %.3g", #value, checkedValue, checkedWanted, static_cast<double>(tolerance)); \
			check::fail(__FILE__, __LINE__, checkedText); \
		} \
	} while (false)

/** Prints a measured value under the test. */
#define SHOW(...) do { std::printf("    "); std::printf(__VA_ARGS__); std::printf("\n"); } while (false)
