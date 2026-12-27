#include "CornicheRun.h"

#include "Components/StaticMeshComponent.h"
#include "CornicheCar.h"
#include "CornicheChassisComponent.h"
#include "CornicheGame.h"
#include "CornicheGraphics.h"
#include "CornicheMeters.h"
#include "CornicheRouteAsset.h"
#include "Dom/JsonObject.h"
#include "Dom/JsonValue.h"
#include "Engine/GameInstance.h"
#include "Engine/StaticMesh.h"
#include "Engine/StaticMeshActor.h"
#include "Engine/World.h"
#include "GameFramework/PlayerController.h"
#include "HAL/PlatformMisc.h"
#include "Misc/App.h"
#include "Misc/CommandLine.h"
#include "Misc/DateTime.h"
#include "Misc/FileHelper.h"
#include "Misc/Parse.h"
#include "Misc/Paths.h"
#include "RHIGlobals.h"
#include "Serialization/JsonSerializer.h"
#include "Serialization/JsonWriter.h"
#include "ShaderPipelineCache.h"

namespace
{
constexpr double kMegabyte = 1024.0 * 1024.0;
/** Room for ten minutes at 240 pictures per second. */
constexpr int32 kMaxFrames = 144000;
/** Seconds that the machine gets to load, compile and calm down before anything is counted. */
constexpr double kSettle = 6.0;

struct FNumber
{
	const TCHAR* Name;
	double Value;
};

TSharedRef<FJsonObject> Numbers(std::initializer_list<FNumber> All)
{
	TSharedRef<FJsonObject> Out = MakeShared<FJsonObject>();
	for (const FNumber& One : All) Out->SetNumberField(One.Name, One.Value);
	return Out;
}

TSharedRef<FJsonObject> Test(const corniche::StraightResult& Result)
{
	return Numbers({{TEXT("to100_s"), Result.to100}, {TEXT("to200_s"), Result.to200}, {TEXT("quarter_mile_s"), Result.quarter}, {TEXT("quarter_mile_kmh"), Result.quarterSpeed}, {TEXT("stop_from_100_m"), Result.stop},
		{TEXT("drift_m"), Result.drift}, {TEXT("top_kmh"), Result.top}});
}
} // namespace

void UCornicheRun::OnWorldBeginPlay(UWorld& InWorld)
{
	Super::OnWorldBeginPlay(InWorld);
	StartedAt = FPlatformTime::Seconds() - GStartTime;
	FString Asked;
	static bool bDone = false;
	if (bDone || !FParse::Value(FCommandLine::Get(), TEXT("CornicheRun="), Asked, false)) return;
	bDone = true;
	TArray<FString> Names;
	Asked.ParseIntoArray(Names, TEXT(","));
	Start(Names, FParse::Param(FCommandLine::Get(), TEXT("CornicheQuit")));
}

void UCornicheRun::Start(const TArray<FString>& Names, bool bQuitAfter)
{
	Queue = Names;
	if (Queue.IsEmpty()) Queue.Add(TEXT("Straight"));
	bQuit = bQuitAfter;
	Samples.SetNum(kMaxFrames);
	Scratch.SetNum(kMaxFrames);
	Next();
}

void UCornicheRun::Next()
{
	if (Queue.IsEmpty())
	{
		Phase = EPhase::Idle;
		if (Pad) Pad->Destroy();
		Pad = nullptr;
		Samples.Empty();
		Scratch.Empty();
		if (UCornicheGraphics* Graphics = GetWorld()->GetGameInstance()->GetSubsystem<UCornicheGraphics>()) Graphics->HoldLevel(false);
		if (bQuit) FPlatformMisc::RequestExit(false);
		return;
	}
	Current = Queue[0];
	Queue.RemoveAt(0);
	Clock = 0.0;
	Phase = EPhase::Load;
	UE_LOG(LogCorniche, Display, TEXT("Run '%s'"), *Current);
}

void UCornicheRun::Begin(const FString& Name)
{
	ACornicheCar* Car = ACornicheGame::PlayerCar(GetWorld());
	if (Name.Equals(TEXT("Straight"), ESearchCase::IgnoreCase))
	{
		// A pad of its own, a kilometre above everything: 3 km long, smooth, always the same whatever the map.
		if (!Pad)
		{
			FActorSpawnParameters How;
			How.SpawnCollisionHandlingOverride = ESpawnActorCollisionHandlingMethod::AlwaysSpawn;
			Pad = GetWorld()->SpawnActor<AStaticMeshActor>(FVector(140000.0, 0.0, 200000.0), FRotator::ZeroRotator, How);
			UStaticMeshComponent* Slab = Pad->GetStaticMeshComponent();
			Slab->SetMobility(EComponentMobility::Movable);
			Slab->SetStaticMesh(LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Cube.Cube")));
			Slab->SetWorldScale3D(FVector(3000.0, 40.0, 1.0));
			Slab->SetCollisionProfileName(TEXT("BlockAll"));
		}
		Car->SetScript([](FCornicheOrders& Orders) { Orders.RoadTest = 0; Orders.bAutopilot = false; Orders.Water = 0.0; Orders.Air = corniche::Environment(); });
		Car->PlaceBelow(FVector(0.0, 0.0, 200100.0), 0.0, 0.0);
	}
	else if (Name.Equals(TEXT("Lap"), ESearchCase::IgnoreCase))
	{
		Car->SetScript(nullptr);
		Car->PlaceOnRoad(0.0, 0.0);
	}
}

void UCornicheRun::Tick(float DeltaTime)
{
	Super::Tick(DeltaTime);
	if (Phase == EPhase::Idle) return;
	ACornicheCar* Car = ACornicheGame::PlayerCar(GetWorld());
	if (!Car) return;
	Clock += DeltaTime;
	const bool bStraight = Current.Equals(TEXT("Straight"), ESearchCase::IgnoreCase), bLap = Current.Equals(TEXT("Lap"), ESearchCase::IgnoreCase);

	if (Phase == EPhase::Load)
	{
		// Nothing is worth measuring while shaders are being built. The loading screen never waits for ever.
		const ACornicheGame* Game = GetWorld()->GetAuthGameMode<ACornicheGame>();
		if (Game ? !Game->IsOpen() : (Clock < 180.0 && (!Car->GetVehicle()->IsRunning() || FShaderPipelineCache::NumPrecompilesRemaining() > 0))) return;
		if (!Car->GetVehicle()->IsRunning()) { Finish(TEXT("no ground under the car")); return; }
		if (bLap && !UCornicheRouteAsset::Find()) { Finish(TEXT("this world has no road yet")); return; }
		Begin(Current);
		Phase = EPhase::Settle;
		Clock = 0.0;
		return;
	}
	if (Phase == EPhase::Settle)
	{
		if (Clock < kSettle) return;
		if (UCornicheGraphics* Graphics = GetWorld()->GetGameInstance()->GetSubsystem<UCornicheGraphics>()) Graphics->HoldLevel(true);
		static uint32 Number = 0;
		if (bStraight) Car->SetScript([This = ++Number](FCornicheOrders& Orders) { Orders.RoadTest = This; Orders.bAutopilot = false; Orders.Water = 0.0; Orders.Air = corniche::Environment(); });
		if (bLap) Car->SetAutopilot(true);
		Stats.attach(Samples.GetData(), Scratch.GetData(), kMaxFrames);
		Stats.clear();
		WorstMemory = WorstVideo = Way = 0.0;
		Phase = EPhase::Measure;
		Clock = 0.0;
		return;
	}

	corniche::FrameSample Sample = CornicheMeters::Frame();
	Way += FMath::Abs(Car->GetVehicle()->Shown().speed) * DeltaTime;
	Sample.distance = static_cast<float>(Way);
	Sample.time = static_cast<float>(Clock);
	Stats.add(Sample);
	if (Stats.count() % 30 == 1)
	{
		const CornicheMeters::FMemory Memory = CornicheMeters::Memory();
		WorstMemory = FMath::Max(WorstMemory, Memory.Physical / kMegabyte);
		WorstVideo = FMath::Max(WorstVideo, Memory.Video / kMegabyte);
	}

	if (bStraight)
	{
		if (Car->GetVehicle()->RoadTest().finished) Finish(FString());
		else if (Clock > 90.0) Finish(TEXT("the car did not finish the road test"));
	}
	else if (bLap)
	{
		if (Way >= UCornicheRouteAsset::Find()->Length()) Finish(FString());
		else if (Clock > 1500.0) Finish(TEXT("the lap took more than 25 minutes"));
	}
	else if (Clock > 30.0) Finish(FString());
}

TSharedRef<FJsonObject> UCornicheRun::Frames(const corniche::FrameSummary& S) const
{
	return Numbers({{TEXT("frames"), static_cast<double>(S.frames)}, {TEXT("seconds"), S.seconds}, {TEXT("average_fps"), S.averageFps}, {TEXT("low_1_percent_fps"), S.lowOnePercentFps}, {TEXT("low_01_percent_fps"), S.lowPointOneFps},
		{TEXT("median_ms"), S.medianMs}, {TEXT("p95_ms"), S.p95Ms}, {TEXT("p99_ms"), S.p99Ms}, {TEXT("worst_ms"), S.worstMs}, {TEXT("jitter_ms"), S.jitterMs}, {TEXT("gpu_median_ms"), S.gpuMedianMs}, {TEXT("gpu_p95_ms"), S.gpuP95Ms},
		{TEXT("gpu_p99_ms"), S.gpuP99Ms}, {TEXT("game_median_ms"), S.gameMedianMs}, {TEXT("game_p99_ms"), S.gameP99Ms}, {TEXT("render_median_ms"), S.renderMedianMs}, {TEXT("render_p99_ms"), S.renderP99Ms}, {TEXT("hitches"), static_cast<double>(S.hitches)},
		{TEXT("time_lost_in_hitches_ms"), S.hitchMs}});
}

void UCornicheRun::Finish(const FString& Problem)
{
	ACornicheCar* Car = ACornicheGame::PlayerCar(GetWorld());
	const UCornicheVehicleComponent* Vehicle = Car->GetVehicle();
	TSharedRef<FJsonObject> Report = MakeShared<FJsonObject>();
	Report->SetStringField(TEXT("run"), Current);
	Report->SetStringField(TEXT("car"), Vehicle->IsRunning() ? FString(ANSI_TO_TCHAR(Vehicle->Specification().name)) : FString());
	Report->SetStringField(TEXT("map"), GetWorld()->GetMapName());
	Report->SetStringField(TEXT("card"), GRHIAdapterName);
	const UCornicheGraphics* Graphics = GetWorld()->GetGameInstance()->GetSubsystem<UCornicheGraphics>();
	Report->SetStringField(TEXT("profile"), Graphics && Graphics->Profile() ? Graphics->Profile()->Id : FString(TEXT("none")));
	if (Problem.IsEmpty())
	{
		const corniche::FrameSummary Summary = Stats.summary();
		Report->SetObjectField(TEXT("frame_times"), Frames(Summary));
		Report->SetObjectField(TEXT("machine"), Numbers({{TEXT("load_s"), StartedAt}, {TEXT("memory_mb"), WorstMemory}, {TEXT("video_memory_mb"), WorstVideo}, {TEXT("video_budget_mb"), CornicheMeters::Memory().VideoBudget / kMegabyte},
			{TEXT("render_scale"), CornicheMeters::RenderScale()}, {TEXT("physics_step_us"), Vehicle->StepCost()}, {TEXT("clock_gap_cm"), Vehicle->WorstClockGap()}}));
		TArray<TSharedPtr<FJsonValue>> Hitches;
		for (int32 i = 0; i < FMath::Min(Stats.hitchCount(), 40); ++i)
		{
			const corniche::Hitch& One = Stats.hitch(i);
			TSharedRef<FJsonObject> Entry = Numbers({{TEXT("at_m"), One.distance}, {TEXT("at_s"), One.time}, {TEXT("ms"), One.frameMs}, {TEXT("usual_ms"), One.usualMs}});
			Entry->SetStringField(TEXT("late"), FString::Chr(static_cast<TCHAR>(One.cause)));
			Hitches.Add(MakeShared<FJsonValueObject>(Entry));
		}
		Report->SetArrayField(TEXT("hitches"), Hitches);
		UE_LOG(LogCorniche, Display, TEXT("Run '%s': %.1f images/s, 1%% low %.1f, 0.1%% low %.1f, median %.2f ms, p99 %.2f ms, GPU %.2f ms, %d hitches"), *Current, Summary.averageFps, Summary.lowOnePercentFps, Summary.lowPointOneFps, Summary.medianMs,
			Summary.p99Ms, Summary.gpuMedianMs, Summary.hitches);
		if (Current.Equals(TEXT("Straight"), ESearchCase::IgnoreCase))
		{
			const corniche::StraightResult Here = Vehicle->RoadTest(), Alone = corniche::benchStraight(Vehicle->Specification(), 78.0, 1.0 / 120.0);
			Report->SetObjectField(TEXT("road_test"), Test(Here));
			Report->SetObjectField(TEXT("road_test_without_the_engine"), Test(Alone));
			UE_LOG(LogCorniche, Display, TEXT("0-100 %.2f s (alone %.2f), 0-200 %.2f s (%.2f), quarter mile %.2f s (%.2f), 100-0 %.1f m (%.1f), physics %.1f us per step, clocks %.3f cm apart"), Here.to100, Alone.to100, Here.to200, Alone.to200, Here.quarter,
				Alone.quarter, Here.stop, Alone.stop, Vehicle->StepCost(), Vehicle->WorstClockGap());
		}
	}
	else
	{
		Report->SetStringField(TEXT("problem"), Problem);
		UE_LOG(LogCorniche, Warning, TEXT("Run '%s': %s"), *Current, *Problem);
	}
	Write(Current, Report);
	Car->SetScript(nullptr);
	Car->SetAutopilot(false);
	Next();
}

void UCornicheRun::Write(const FString& Name, const TSharedRef<FJsonObject>& Report) const
{
	FString Text;
	const TSharedRef<TJsonWriter<>> Writer = TJsonWriterFactory<>::Create(&Text);
	FJsonSerializer::Serialize(Report, Writer);
	const FString Path = FPaths::ProjectSavedDir() / TEXT("Corniche") / FString::Printf(TEXT("%s-%s"), *Name, *FDateTime::Now().ToString(TEXT("%Y%m%d-%H%M%S")));
	FFileHelper::SaveStringToFile(Text, *(Path + TEXT(".json")), FFileHelper::EEncodingOptions::ForceUTF8WithoutBOM);
	if (Stats.count() > 0)
	{
		FString Table(TEXT("time_s,distance_m,frame_ms,game_ms,render_ms,gpu_ms\n"));
		Table.Reserve(48 * Stats.count());
		for (int32 i = 0; i < Stats.count(); ++i)
		{
			const corniche::FrameSample& One = Samples[i];
			Table.Appendf(TEXT("%.3f,%.1f,%.3f,%.3f,%.3f,%.3f\n"), One.time, One.distance, One.frameMs, One.gameMs, One.renderMs, One.gpuMs);
		}
		FFileHelper::SaveStringToFile(Table, *(Path + TEXT(".csv")), FFileHelper::EEncodingOptions::ForceUTF8WithoutBOM);
	}
	UE_LOG(LogCorniche, Display, TEXT("Report: %s.json"), *Path);
}
