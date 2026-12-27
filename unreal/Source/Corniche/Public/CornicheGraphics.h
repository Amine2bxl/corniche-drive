// The graphics profiles, and what keeps the frame time steady inside a profile.
// The profiles are lists of engine variables in Config/DefaultGame.ini: anybody can change them without touching the code. Unreal moves the resolution by itself within the limits of
// the profile; the governor of the core watches time and video memory, and gives up or takes back detail in steps that are not seen.
#pragma once

#include "Corniche/QualityGovernor.h"
#include "CoreMinimal.h"
#include "Engine/DeveloperSettings.h"
#include "Stats/Stats.h"
#include "Subsystems/GameInstanceSubsystem.h"
#include "Tickable.h"
#include "CornicheGraphics.generated.h"

class FSubsystemCollectionBase;

USTRUCT()
struct FCornicheProfile
{
	GENERATED_BODY()

	/** Name used by the console and the configuration. */
	UPROPERTY(EditAnywhere, Config, Category = Profile)
	FString Id;

	/** Name shown to the player. */
	UPROPERTY(EditAnywhere, Config, Category = Profile)
	FString Title;

	/** Pictures per second to hold. Zero leaves the resolution alone and lets each picture take its time. */
	UPROPERTY(EditAnywhere, Config, Category = Profile)
	float TargetFps = 60.0f;

	/** Keeps each picture on the screen for the same number of refreshes, at the slowest regular pace that reaches TargetFps. Without it pictures appear as soon as they are ready. */
	UPROPERTY(EditAnywhere, Config, Category = Profile)
	bool bFollowScreen = true;

	/** Limits of the internal resolution, per cent of the output on each axis. */
	UPROPERTY(EditAnywhere, Config, Category = Profile)
	float MinScale = 50.0f;

	UPROPERTY(EditAnywhere, Config, Category = Profile)
	float MaxScale = 67.0f;

	/** Engine variables of the profile: "name value". */
	UPROPERTY(EditAnywhere, Config, Category = Profile)
	TArray<FString> Variables;

	/** What each step of the governor changes, from the lightest to the full profile: "name value, name value". */
	UPROPERTY(EditAnywhere, Config, Category = Profile)
	TArray<FString> Levels;
};

UCLASS(Config = Game, DefaultConfig, meta = (DisplayName = "Corniche: graphics profiles"))
class CORNICHE_API UCornicheGraphicsSettings : public UDeveloperSettings
{
	GENERATED_BODY()

public:
	UPROPERTY(EditAnywhere, Config, Category = Profiles)
	TArray<FCornicheProfile> Profiles;

	/** Used when the player has not chosen one. */
	UPROPERTY(EditAnywhere, Config, Category = Profiles)
	FString DefaultProfile;
};

UCLASS()
class CORNICHE_API UCornicheGraphics : public UGameInstanceSubsystem, public FTickableGameObject
{
	GENERATED_BODY()

public:
	/** By name, or "next". False when there is no such profile. */
	bool UseProfile(const FString& Id);
	const FCornicheProfile* Profile() const { return Current; }
	int32 Level() const { return Governor.level(); }
	/** A measured run holds the level still: a result must not depend on what happened before it. */
	void HoldLevel(bool bHold) { bHeld = bHold; }

	virtual void Initialize(FSubsystemCollectionBase& Collection) override;
	virtual void Deinitialize() override;
	virtual void Tick(float DeltaTime) override;
	virtual TStatId GetStatId() const override { RETURN_QUICK_DECLARE_CYCLE_STAT(UCornicheGraphics, STATGROUP_Tickables); }
	virtual ETickableTickType GetTickableTickType() const override { return IsTemplate() ? ETickableTickType::Never : ETickableTickType::Always; }

private:
	void Set(const FString& NameAndValue);
	void ApplyLevel();
	void Release();

	const FCornicheProfile* Current = nullptr;
	corniche::QualityGovernor Governor;
	TSet<FString> Changed;
	double MemoryShare = 0.0;
	double NextMemory = 0.0;
	bool bHeld = false;
};
