using UnrealBuildTool;

// Brings what the pipelines have made into the engine. Only in the editor: nothing of it goes with the game.
public class CornicheEditor : ModuleRules
{
	public CornicheEditor(ReadOnlyTargetRules Target) : base(Target)
	{
		PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
		CppStandard = CppStandardVersion.Cpp20;
		bUseUnity = false;

		PublicDependencyModuleNames.AddRange(new[] { "Core", "CoreUObject", "Engine" });
		PrivateDependencyModuleNames.AddRange(new[] { "Corniche", "CornicheCore", "UnrealEd", "MaterialEditor", "AssetRegistry", "MeshDescription", "StaticMeshDescription", "PhysicsCore" });
	}
}
