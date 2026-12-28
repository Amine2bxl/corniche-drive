// Measured runs, without a player: the road test on a flat pad, a lap of the road on autopilot, a stand in front of a view. Each writes what it found in Saved/Corniche, as numbers that
// can be compared from one version to the next. From the command line: -CornicheRun=Straight,Lap -CornicheQuit
#pragma once

#include "Corniche/FrameStats.h"
#include "CornicheTypes.h"
#include "Stats/Stats.h"
#include "Subsystems/WorldSubsystem.h"
#include "CornicheRun.generated.h"

class ACornicheCar;
class AStaticMeshActor;
class FJsonObject;
class UWorld;

UCLASS()
class CORNICHE_API UCornicheRun : public UTickableWorldSubsystem
{
	GENERATED_BODY()

public:
	void Start(const TArray<FString>& Names, bool bQuitAfter);
	bool IsRunning() const { return Phase != EPhase::Idle; }
	/** Nobody else on the road while the car is timed: what stands in its way would decide the result. */
	bool WantsEmptyRoad() const { return IsRunning() && !Current.Equals(TEXT("Stand"), ESearchCase::IgnoreCase); }

	virtual void OnWorldBeginPlay(UWorld& InWorld) override;
	virtual void Tick(float DeltaTime) override;
	virtual TStatId GetStatId() const override { RETURN_QUICK_DECLARE_CYCLE_STAT(UCornicheRun, STATGROUP_Tickables); }
	virtual bool DoesSupportWorldType(const EWorldType::Type WorldType) const override { return WorldType == EWorldType::Game || WorldType == EWorldType::PIE; }

private:
	enum class EPhase : uint8 { Idle, Load, Settle, Measure };

	void Begin(const FString& Name);
	void Finish(const FString& Problem);
	void Next();
	TSharedRef<FJsonObject> Frames(const corniche::FrameSummary& Summary) const;
	void Write(const FString& Name, const TSharedRef<FJsonObject>& Report) const;

	TArray<FString> Queue;
	FString Current;
	EPhase Phase = EPhase::Idle;
	bool bQuit = false;
	double Clock = 0.0, Way = 0.0;
	double WorstMemory = 0.0, WorstVideo = 0.0;
	double StartedAt = 0.0;

	TArray<corniche::FrameSample> Samples;
	TArray<float> Scratch;
	corniche::FrameStats Stats;

	UPROPERTY(Transient)
	TObjectPtr<AStaticMeshActor> Pad;
};
