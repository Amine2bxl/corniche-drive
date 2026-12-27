#include "CornicheGraphics.h"

#include "CornicheMeters.h"
#include "CornicheTypes.h"
#include "HAL/IConsoleManager.h"
#include "HAL/PlatformTime.h"
#include "Misc/CommandLine.h"
#include "Misc/ConfigCacheIni.h"
#include "Misc/Parse.h"
#include "Subsystems/SubsystemCollection.h"

namespace
{
const TCHAR* const kSection = TEXT("Corniche.Player");
const FName kTag(TEXT("Corniche"));
} // namespace

void UCornicheGraphics::Initialize(FSubsystemCollectionBase& Collection)
{
	Super::Initialize(Collection);
	FString Id = GetDefault<UCornicheGraphicsSettings>()->DefaultProfile;
	if (GConfig) GConfig->GetString(kSection, TEXT("Profile"), Id, GGameUserSettingsIni);
	FParse::Value(FCommandLine::Get(), TEXT("CornicheProfile="), Id);
	if (Id != TEXT("none")) UseProfile(Id);
}

void UCornicheGraphics::Deinitialize()
{
	Release();
	Super::Deinitialize();
}

void UCornicheGraphics::Release()
{
	for (const FString& Name : Changed)
	{
		if (IConsoleVariable* Variable = IConsoleManager::Get().FindConsoleVariable(*Name)) Variable->Unset(ECVF_SetByConsole, kTag);
	}
	Changed.Reset();
	Current = nullptr;
}

void UCornicheGraphics::Set(const FString& NameAndValue)
{
	FString Name, Value;
	if (!NameAndValue.TrimStartAndEnd().Split(TEXT(" "), &Name, &Value)) return;
	IConsoleVariable* Variable = IConsoleManager::Get().FindConsoleVariable(*Name);
	if (!Variable) { UE_LOG(LogCorniche, Warning, TEXT("This engine has no variable %s"), *Name); return; }
	Variable->Set(*Value.TrimStart(), ECVF_SetByConsole, kTag);
	Changed.Add(Name);
}

bool UCornicheGraphics::UseProfile(const FString& Id)
{
	const TArray<FCornicheProfile>& All = GetDefault<UCornicheGraphicsSettings>()->Profiles;
	const int32 Now = Current ? static_cast<int32>(Current - All.GetData()) : -1;
	const int32 Wanted = Id == TEXT("next") && All.Num() > 0 ? (Now + 1) % All.Num() : All.IndexOfByPredicate([&](const FCornicheProfile& P) { return P.Id.Equals(Id, ESearchCase::IgnoreCase); });
	if (!All.IsValidIndex(Wanted)) { UE_LOG(LogCorniche, Warning, TEXT("No graphics profile named '%s'"), *Id); return false; }

	Release();
	Current = &All[Wanted];
	// The quality groups first: each sets many variables, among them some that the profile then sets itself.
	for (const FString& One : Current->Variables) if (One.StartsWith(TEXT("sg."))) Set(One);
	for (const FString& One : Current->Variables) if (!One.StartsWith(TEXT("sg."))) Set(One);

	const bool bSteady = Current->TargetFps > 0.0f;
	const corniche::Pacing Pace = Current->bFollowScreen ? corniche::paceFor(CornicheMeters::ScreenHertz(), Current->TargetFps) : corniche::Pacing{1, Current->TargetFps};
	const float Budget = bSteady ? static_cast<float>(1000.0 / Pace.fps) : 33.3f;
	Set(FString::Printf(TEXT("r.VSync %d"), bSteady && Current->bFollowScreen ? 1 : 0));
	Set(FString::Printf(TEXT("rhi.SyncInterval %d"), Pace.refreshes));
	Set(FString::Printf(TEXT("r.ScreenPercentage %f"), Current->MaxScale));
	Set(FString::Printf(TEXT("r.DynamicRes.OperationMode %d"), bSteady && Current->MinScale < Current->MaxScale ? 2 : 0));
	Set(FString::Printf(TEXT("r.DynamicRes.MinScreenPercentage %f"), Current->MinScale));
	Set(FString::Printf(TEXT("r.DynamicRes.MaxScreenPercentage %f"), Current->MaxScale));
	Set(FString::Printf(TEXT("r.DynamicRes.FrameTimeBudget %f"), Budget));

	corniche::GovernorSettings Settings;
	Settings.targetMs = Budget;
	Settings.minScale = 0.01 * Current->MinScale;
	Settings.maxScale = 0.01 * Current->MaxScale;
	Settings.levels = FMath::Max(1, Current->Levels.Num());
	Settings.maxLevel = Settings.levels - 1;
	Governor.setup(Settings, Settings.maxLevel);
	ApplyLevel();
	if (GConfig)
	{
		GConfig->SetString(kSection, TEXT("Profile"), *Current->Id, GGameUserSettingsIni);
		GConfig->Flush(false, GGameUserSettingsIni);
	}
	UE_LOG(LogCorniche, Display, TEXT("Graphics profile: %s, %.1f ms per picture"), *Current->Id, Budget);
	return true;
}

void UCornicheGraphics::ApplyLevel()
{
	if (!Current || !Current->Levels.IsValidIndex(Governor.level())) return;
	TArray<FString> Parts;
	Current->Levels[Governor.level()].ParseIntoArray(Parts, TEXT(","));
	for (const FString& One : Parts) Set(One);
}

void UCornicheGraphics::Tick(float DeltaTime)
{
	if (!Current || Current->TargetFps <= 0.0f || bHeld) return;
	const double Now = FPlatformTime::Seconds();
	if (Now > NextMemory)
	{
		NextMemory = Now + 0.5;
		MemoryShare = CornicheMeters::Memory().VideoShare();
	}
	const corniche::FrameSample Frame = CornicheMeters::Frame();
	corniche::GovernorSample Sample;
	Sample.gpuMs = Frame.gpuMs;
	Sample.cpuMs = FMath::Max(Frame.gameMs, Frame.renderMs);
	Sample.memoryShare = MemoryShare;
	Sample.scale = CornicheMeters::RenderScale();
	if (Governor.update(Sample, DeltaTime))
	{
		ApplyLevel();
		UE_LOG(LogCorniche, Display, TEXT("Detail level %d of %d (GPU %.1f ms, video memory %.0f %%)"), Governor.level(), Current->Levels.Num() - 1, Governor.filteredGpuMs(), 100.0 * MemoryShare);
	}
}
