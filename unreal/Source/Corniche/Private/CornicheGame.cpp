#include "CornicheGame.h"

#include "CornicheCar.h"
#include "CornicheCarAsset.h"
#include "CornicheChassisComponent.h"
#include "CornicheCurtain.h"
#include "CornicheEffects.h"
#include "CornicheGraphics.h"
#include "CornicheLamps.h"
#include "CornicheRun.h"
#include "CornicheSky.h"
#include "CornicheTraffic.h"
#include "CornicheVehicleComponent.h"
#include "Engine/DirectionalLight.h"
#include "Engine/Engine.h"
#include "Engine/GameInstance.h"
#include "Engine/GameViewportClient.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "GameFramework/Controller.h"
#include "GameFramework/PlayerController.h"
#include "HAL/IConsoleManager.h"
#include "HAL/PlatformTime.h"
#include "Kismet/GameplayStatics.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"
#include "ShaderPipelineCache.h"

ACornicheGame::ACornicheGame()
{
	PrimaryActorTick.bCanEverTick = true;
	DefaultPawnClass = ACornicheCar::StaticClass();
}

ACornicheCar* ACornicheGame::PlayerCar(const UWorld* World) { return World ? Cast<ACornicheCar>(UGameplayStatics::GetPlayerPawn(World, 0)) : nullptr; }

ACornicheSky* ACornicheGame::Sky(const UWorld* World)
{
	for (TActorIterator<ACornicheSky> It(World); It; ++It) return *It;
	return nullptr;
}

ACornicheEffects* ACornicheGame::Effects(const UWorld* World)
{
	for (TActorIterator<ACornicheEffects> It(World); It; ++It) return *It;
	return nullptr;
}

void ACornicheGame::StartPlay()
{
	// Before anything else: whoever plays must not see the world being put together.
	Loading.close();
	Begun = FPlatformTime::Seconds();
	if (GEngine && GEngine->GameViewport)
	{
		SAssignNew(Curtain, SCornicheCurtain);
		GEngine->GameViewport->AddViewportWidgetContent(Curtain.ToSharedRef(), 100);
	}
	FShaderPipelineCache::SetBatchMode(FShaderPipelineCache::BatchMode::Fast);
	if (UCornicheGraphics* Graphics = GetGameInstance()->GetSubsystem<UCornicheGraphics>()) Graphics->HoldLevel(true);

	FString Wanted;
	if (FParse::Value(FCommandLine::Get(), TEXT("CornicheCar="), Wanted)) Model = Wanted.Equals(TEXT("rs6"), ESearchCase::IgnoreCase) ? ECornicheModel::RS6 : ECornicheModel::SVJ;
	// Both cars stay in memory: changing from one to the other must not stop the picture.
	for (const ECornicheModel One : {ECornicheModel::RS6, ECornicheModel::SVJ})
	{
		if (UCornicheCarAsset* Car = UCornicheCarAsset::Find(One)) Garage.Add(Car);
	}
	// A map without any sun gets ours; one that brings its own light, such as the templates of the engine, keeps it.
	if (!Sky(GetWorld()) && !TActorIterator<ADirectionalLight>(GetWorld())) GetWorld()->SpawnActor<ACornicheSky>();
	// Of the world, not of the car: rubber stays on the road when the player takes the other one.
	GetWorld()->SpawnActor<ACornicheEffects>();
	// The lamps belong to the streets of this world.
	if (GetWorld()->GetMapName().EndsWith(TEXT("Corniche")) && !TActorIterator<ACornicheLamps>(GetWorld())) GetWorld()->SpawnActor<ACornicheLamps>();
	if (GetWorld()->GetMapName().EndsWith(TEXT("Corniche"))) GetWorld()->SpawnActor<ACornicheTraffic>();
	Super::StartPlay();
}

APawn* ACornicheGame::SpawnDefaultPawnFor_Implementation(AController* NewPlayer, AActor* StartSpot)
{
	FTransform Where = StartSpot ? FTransform(FRotator(0.0, StartSpot->GetActorRotation().Yaw, 0.0), StartSpot->GetActorLocation()) : FTransform::Identity;
	return SpawnDefaultPawnAtTransform(NewPlayer, Where);
}

APawn* ACornicheGame::SpawnDefaultPawnAtTransform_Implementation(AController* NewPlayer, const FTransform& SpawnTransform)
{
	FActorSpawnParameters How;
	How.Instigator = GetInstigator();
	How.ObjectFlags |= RF_Transient;
	How.SpawnCollisionHandlingOverride = ESpawnActorCollisionHandlingMethod::AlwaysSpawn;
	How.bDeferConstruction = true;
	ACornicheCar* Car = GetWorld()->SpawnActor<ACornicheCar>(ACornicheCar::StaticClass(), SpawnTransform, How);
	if (!Car) return nullptr;
	Car->Model = Model;
	Car->bStartHere = bOnTheSpot;
	Car->StartDistance = StartAt;
	Car->Hold(!Loading.isOpen());
	Car->FinishSpawning(SpawnTransform);
	return Car;
}

ACornicheCar* ACornicheGame::UseCar(ECornicheModel Wanted)
{
	APlayerController* Player = GetWorld()->GetFirstPlayerController();
	ACornicheCar* Old = PlayerCar(GetWorld());
	if (!Player) return nullptr;
	Model = Wanted;
	const FTransform Where = Old ? FTransform(FRotator(0.0, Old->GetActorRotation().Yaw, 0.0), Old->GetActorLocation()) : FTransform::Identity;
	const corniche::CameraView View = Old ? Old->GetView() : corniche::CameraView::Chase;
	bOnTheSpot = Old && !Old->IsAtSea();
	StartAt = Old ? Old->LastGoodDistance() : 0.0;
	Player->UnPossess();
	if (Old) Old->Destroy();
	RestartPlayerAtTransform(Player, Where);
	bOnTheSpot = false;
	ACornicheCar* New = PlayerCar(GetWorld());
	if (New) New->UseView(View);
	return New;
}

void ACornicheGame::EndPlay(const EEndPlayReason::Type EndPlayReason)
{
	if (Curtain.IsValid() && GEngine && GEngine->GameViewport) GEngine->GameViewport->RemoveViewportWidgetContent(Curtain.ToSharedRef());
	Curtain.Reset();
	Super::EndPlay(EndPlayReason);
}

void ACornicheGame::Load(float DeltaSeconds)
{
	const ACornicheCar* Car = PlayerCar(GetWorld());
	const bool bStanding = Car && Car->GetVehicle()->IsRunning();
	if (!Loading.isOpen())
	{
		const FCornicheWork Work = FCornicheWork::Left(*GetWorld());
		Doing = Work.Words;
		Loading.update(bStanding, Work.Number, DeltaSeconds);
		if (Loading.isOpen())
		{
			UE_LOG(LogCorniche, Display, TEXT("Ready after %.1f s"), FPlatformTime::Seconds() - Begun);
			if (Loading.gaveUp()) UE_LOG(LogCorniche, Warning, TEXT("Not everything was ready: %d left, ground under the car: %d"), Work.Number, bStanding ? 1 : 0);
			// From now on whatever is left to prepare must not disturb the pictures.
			FShaderPipelineCache::SetBatchMode(FShaderPipelineCache::BatchMode::Background);
			if (UCornicheGraphics* Graphics = GetGameInstance()->GetSubsystem<UCornicheGraphics>()) Graphics->HoldLevel(false);
			for (TActorIterator<ACornicheCar> It(GetWorld()); It; ++It) It->Hold(false);
		}
	}
	else Loading.update(bStanding, 0.0, DeltaSeconds);
	if (Curtain.IsValid()) Curtain->Show(Loading.shade(), Car ? Car->Darkness() : 0.0, Doing);
}

void ACornicheGame::Tick(float DeltaSeconds)
{
	Super::Tick(DeltaSeconds);
	Load(DeltaSeconds);
	// The same weather for the light, the materials and the tyres.
	if (const ACornicheSky* Over = Sky(GetWorld()))
	{
		for (TActorIterator<ACornicheCar> It(GetWorld()); It; ++It) It->SetWeather(Over->Weather().film, Over->Air(), Over->Night(), Over->Weather().rain);
	}
}

// ---------------------------------------------------------------- console
namespace
{
using FArguments = TArray<FString>;

double Number(const FArguments& Args, int32 Index, double Otherwise) { return Args.IsValidIndex(Index) ? FCString::Atod(*Args[Index]) : Otherwise; }

const FAutoConsoleCommandWithWorldAndArgs GCar(TEXT("Corniche.Car"), TEXT("rs6, svj or next: changes the car"), FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const FArguments& Args, UWorld* World) {
	ACornicheGame* Game = World ? World->GetAuthGameMode<ACornicheGame>() : nullptr;
	if (!Game) return;
	const ACornicheCar* Now = ACornicheGame::PlayerCar(World);
	const FString Which = Args.Num() > 0 ? Args[0].ToLower() : FString(TEXT("next"));
	const bool bSVJ = Which == TEXT("svj") || (Which != TEXT("rs6") && Now && Now->Model == ECornicheModel::RS6);
	Game->UseCar(bSVJ ? ECornicheModel::SVJ : ECornicheModel::RS6);
}));

const FAutoConsoleCommandWithWorldAndArgs GView(TEXT("Corniche.View"), TEXT("0 chase, 1 cockpit, 2 hood, 3 front, 4 rear, 5 orbit"), FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const FArguments& Args, UWorld* World) {
	if (ACornicheCar* Car = ACornicheGame::PlayerCar(World)) Car->UseView(static_cast<corniche::CameraView>(FMath::Clamp(static_cast<int32>(Number(Args, 0, 0.0)), 0, static_cast<int32>(corniche::CameraView::Count) - 1)));
}));

const FAutoConsoleCommandWithWorldAndArgs GRain(TEXT("Corniche.Rain"), TEXT("Millimetres per hour. A second value of 1 puts the weather there at once"), FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const FArguments& Args, UWorld* World) {
	ACornicheSky* Sky = World ? ACornicheGame::Sky(World) : nullptr;
	if (!Sky) return;
	Sky->Rain = FMath::Clamp(Number(Args, 0, 0.0), 0.0, 100.0);
	if (Number(Args, 1, 0.0) > 0.0) Sky->Settle();
}));

const FAutoConsoleCommandWithWorldAndArgs GTime(TEXT("Corniche.Time"), TEXT("Local hour, then how many times faster than a clock the day goes"), FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const FArguments& Args, UWorld* World) {
	ACornicheSky* Sky = World ? ACornicheGame::Sky(World) : nullptr;
	if (!Sky) return;
	Sky->Hour = FMath::Clamp(Number(Args, 0, Sky->Hour), 0.0, 23.999);
	Sky->Pace = Number(Args, 1, Sky->Pace);
	Sky->Settle();
}));

const FAutoConsoleCommandWithWorldAndArgs GDate(TEXT("Corniche.Date"), TEXT("Month and day, which also decide how full the moon is"), FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const FArguments& Args, UWorld* World) {
	ACornicheSky* Sky = World ? ACornicheGame::Sky(World) : nullptr;
	if (!Sky) return;
	Sky->Month = FMath::Clamp(static_cast<int32>(Number(Args, 0, Sky->Month)), 1, 12);
	Sky->Day = FMath::Clamp(static_cast<int32>(Number(Args, 1, Sky->Day)), 1, 31);
	Sky->Settle();
}));

const FAutoConsoleCommandWithWorldAndArgs GClouds(TEXT("Corniche.Clouds"), TEXT("Share of the sky, 0 to 1, then the wind in m/s. A third value of 1 puts the weather there at once"), FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const FArguments& Args, UWorld* World) {
	ACornicheSky* Sky = World ? ACornicheGame::Sky(World) : nullptr;
	if (!Sky) return;
	Sky->Cloud = FMath::Clamp(Number(Args, 0, Sky->Cloud), 0.0, 1.0);
	Sky->Wind = FMath::Clamp(Number(Args, 1, Sky->Wind), 0.0, 30.0);
	if (Number(Args, 2, 0.0) > 0.0) Sky->Settle();
}));

const FAutoConsoleCommandWithWorldAndArgs GProfile(TEXT("Corniche.Profile"), TEXT("Name of a graphics profile, or next"), FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const FArguments& Args, UWorld* World) {
	UCornicheGraphics* Graphics = World && World->GetGameInstance() ? World->GetGameInstance()->GetSubsystem<UCornicheGraphics>() : nullptr;
	if (Graphics) Graphics->UseProfile(Args.Num() > 0 ? Args[0] : FString(TEXT("next")));
}));

const FAutoConsoleCommandWithWorldAndArgs GAutopilot(TEXT("Corniche.Autopilot"), TEXT("1 or 0"), FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const FArguments& Args, UWorld* World) {
	if (ACornicheCar* Car = ACornicheGame::PlayerCar(World)) Car->SetAutopilot(Number(Args, 0, 1.0) != 0.0);
}));

const FAutoConsoleCommandWithWorldAndArgs GLamps(TEXT("Corniche.Lamps"), TEXT("high, left, right or hazard: what the keys J, 1, 3 and 2 do"), FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const FArguments& Args, UWorld* World) {
	ACornicheCar* Car = ACornicheGame::PlayerCar(World);
	if (!Car || Args.IsEmpty()) return;
	const FString Which = Args[0].ToLower();
	if (Which == TEXT("high")) Car->GetLamps().toggleHighBeam();
	else if (Which == TEXT("hazard")) Car->GetLamps().toggleHazard();
	else if (Which == TEXT("left")) Car->GetLamps().indicate(1);
	else if (Which == TEXT("right")) Car->GetLamps().indicate(-1);
}));

const FAutoConsoleCommandWithWorldAndArgs GGo(TEXT("Corniche.Go"), TEXT("Metres along the road, then km/h"), FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const FArguments& Args, UWorld* World) {
	if (ACornicheCar* Car = ACornicheGame::PlayerCar(World)) Car->PlaceOnRoad(Number(Args, 0, 0.0), Number(Args, 1, 0.0) / 3.6);
}));

const FAutoConsoleCommandWithWorldAndArgs GRun(TEXT("Corniche.Run"), TEXT("Measured runs, one after the other: Straight, Lap, Stand. Results in Saved/Corniche"), FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const FArguments& Args, UWorld* World) {
	if (UCornicheRun* Runs = World ? World->GetSubsystem<UCornicheRun>() : nullptr) Runs->Start(Args, false);
}));
} // namespace
