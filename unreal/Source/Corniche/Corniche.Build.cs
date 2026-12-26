using UnrealBuildTool;

// The game: everything that knows both the simulation core and the engine.
public class Corniche : ModuleRules
{
	public Corniche(ReadOnlyTargetRules Target) : base(Target)
	{
		PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
		PublicDependencyModuleNames.AddRange(new[] { "Core", "CoreUObject", "Engine", "CornicheCore" });
	}
}
