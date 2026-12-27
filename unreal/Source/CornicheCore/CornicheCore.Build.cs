using UnrealBuildTool;

// Simulation core: physics, engine sound, frame statistics, quality governor. It knows nothing of the engine, which is why unreal/Tests/Core can build and test it anywhere.
public class CornicheCore : ModuleRules
{
	public CornicheCore(ReadOnlyTargetRules Target) : base(Target)
	{
		// The same arithmetic in the tests and in the game: no fast-math, no shared precompiled header that would bring it back.
		PCHUsage = PCHUsageMode.NoPCHs;
		FPSemantics = FPSemanticsMode.Precise;
		bUseUnity = false;
		CppStandard = CppStandardVersion.Cpp20;
		// Physics runs 960 times per second: optimised even when the rest of the game is built for debugging.
		OptimizeCode = CodeOptimization.Always;

		PublicDependencyModuleNames.Add("Core");
	}
}
