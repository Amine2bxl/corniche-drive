using UnrealBuildTool;

public class CornicheEditorTarget : TargetRules
{
	public CornicheEditorTarget(TargetInfo Target) : base(Target)
	{
		Type = TargetType.Editor;
		DefaultBuildSettings = BuildSettingsVersion.V8;
		IncludeOrderVersion = EngineIncludeOrderVersion.Unreal5_9;
		ExtraModuleNames.AddRange(new[] { "Corniche", "CornicheEditor" });
	}
}
