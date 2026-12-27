using UnrealBuildTool;

// The game: everything that knows both the simulation core and the engine.
public class Corniche : ModuleRules
{
	public Corniche(ReadOnlyTargetRules Target) : base(Target)
	{
		PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
		CppStandard = CppStandardVersion.Cpp20;
		bUseUnity = false; // each file stands on its own, here as in the tests

		PublicDependencyModuleNames.AddRange(new[] { "Core", "CoreUObject", "Engine", "AudioMixer", "DeveloperSettings", "CornicheCore" });
		PrivateDependencyModuleNames.AddRange(new[] { "EnhancedInput", "InputCore", "PhysicsCore", "Chaos", "Slate", "SlateCore", "RenderCore", "RHI", "Json" });
		SetupModulePhysicsSupport(Target);

		// Video memory in use and allowed, asked from Windows itself.
		if (Target.Platform == UnrealTargetPlatform.Win64) PublicSystemLibraries.Add("dxgi.lib");
	}
}
