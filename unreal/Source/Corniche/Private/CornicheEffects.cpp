#include "CornicheEffects.h"

#include "Camera/CameraTypes.h"
#include "Camera/PlayerCameraManager.h"
#include "Components/InstancedStaticMeshComponent.h"
#include "Components/PointLightComponent.h"
#include "Components/SceneComponent.h"
#include "Components/StaticMeshComponent.h"
#include "CornicheCar.h"
#include "CornicheChassisComponent.h"
#include "CornicheGame.h"
#include "CornicheRouteAsset.h"
#include "CornicheSky.h"
#include "CornicheVehicleComponent.h"
#include "Engine/Scene.h"
#include "Engine/StaticMesh.h"
#include "Engine/World.h"
#include "GameFramework/PlayerController.h"
#include "HAL/IConsoleManager.h"
#include "Misc/PackageName.h"
#include "ProfilingDebugging/CpuProfilerTrace.h"

namespace
{
/** Custom numbers of each rectangle: Tint and Tint2 of Shaders/Materials.json. */
constexpr int32 kNumbers = 8;
/** Side of the box of rain, metres: as in Shaders/Rain.hlsl and Pipeline/corniche_world/effects.py. */
constexpr double kBox = 15.0;
/** Speed at which a drop of a steady rain falls, m/s. */
constexpr double kFall = 8.2;
/** Share of a picture during which the shutter is open. */
constexpr double kShutter = 0.5;
/** Rubber lies this far above the surface that the wheels have found, centimetres. */
constexpr double kLift = 0.8;

/** A place that shows nothing. */
const FTransform kNowhere(FQuat::Identity, FVector::ZeroVector, FVector::ZeroVector);

TAutoConsoleVariable<float> GDetail(TEXT("Corniche.EffectsDetail"), 1.0f, TEXT("Share of the puffs of smoke, spray and dust that are drawn, 0.2 to 1. Fewer of them hold as much between them"));

UStaticMesh* Shape(const TCHAR* Name)
{
	const FString Package = FString::Printf(TEXT("/Game/Generated/World/Effects/SM_%s"), Name);
	return FPackageName::DoesPackageExist(Package) ? LoadObject<UStaticMesh>(nullptr, *FString::Printf(TEXT("%s.SM_%s"), *Package, Name)) : nullptr;
}

/** Nothing of this casts a shadow, sends light through the scene, or touches anything. */
void MakeLight(UStaticMeshComponent& Component, int32 Priority)
{
	Component.SetMobility(EComponentMobility::Movable);
	Component.SetCollisionEnabled(ECollisionEnabled::NoCollision);
	Component.SetGenerateOverlapEvents(false);
	Component.SetCanEverAffectNavigation(false);
	Component.SetCastShadow(false);
	Component.bAffectDynamicIndirectLighting = false;
	Component.bAffectDistanceFieldLighting = false;
	Component.bVisibleInRayTracing = false;
	Component.bReceivesDecals = false;
	Component.TranslucencySortPriority = Priority;
}

bool Fill(UInstancedStaticMeshComponent& Component, const TCHAR* Name, int32 Number)
{
	UStaticMesh* Mesh = Shape(Name);
	if (!Mesh) return false;
	Component.SetStaticMesh(Mesh);
	Component.SetNumCustomDataFloats(kNumbers);
	TArray<FTransform> Empty;
	Empty.Init(kNowhere, Number);
	Component.AddInstances(Empty, false, false, false);
	return true;
}

/** A rectangle of the core as an instance of a square of two metres: x along, y across, z towards the eye. */
FTransform Placed(const corniche::Sprite& One, const FVector& Anchor, double Lift)
{
	const FVector Along = CornicheConvert::Direction(One.along), Across = CornicheConvert::Direction(One.across);
	const double Length = Along.Size(), Width = Across.Size();
	if (!(Length > 1e-6 && Width > 1e-6)) return kNowhere;
	const FVector X = Along / Length, Y = Across / Width, Z = FVector::CrossProduct(X, Y);
	return FTransform(FMatrix(X, Y, Z, FVector::ZeroVector).ToQuat(), CornicheConvert::Point(One.centre) - Anchor + Z * Lift, FVector(Length, Width, 1.0));
}

void Tell(UInstancedStaticMeshComponent& Component, int32 Index, const corniche::Sprite& One)
{
	const float Values[kNumbers] = {One.colour[0], One.colour[1], One.colour[2], One.colour[3], One.more[0], One.more[1], One.more[2], One.more[3]};
	Component.SetCustomData(Index, TArrayView<const float>(Values, kNumbers), false);
}

/** Hands the changes over: where the instances are, and the box that holds them all. Nothing is built anew. */
void Send(UInstancedStaticMeshComponent& Component)
{
	Component.MarkRenderInstancesDirty();
	Component.MarkRenderTransformDirty();
}
} // namespace

ACornicheEffects::ACornicheEffects()
{
	// After the camera has found its place: the rectangles face it.
	PrimaryActorTick.bCanEverTick = true;
	PrimaryActorTick.TickGroup = TG_PostUpdateWork;
	SetRootComponent(CreateDefaultSubobject<USceneComponent>(TEXT("Root")));
	RootComponent->SetMobility(EComponentMobility::Movable);

	Puffs = CreateDefaultSubobject<UInstancedStaticMeshComponent>(TEXT("Puffs"));
	Marks = CreateDefaultSubobject<UInstancedStaticMeshComponent>(TEXT("Marks"));
	Glow = CreateDefaultSubobject<UInstancedStaticMeshComponent>(TEXT("Glow"));
	Drops = CreateDefaultSubobject<UStaticMeshComponent>(TEXT("Drops"));
	// What lies on the road comes first, then sparks, smoke and rain.
	int32 Priority = -10;
	for (UStaticMeshComponent* One : {static_cast<UStaticMeshComponent*>(Marks.Get()), static_cast<UStaticMeshComponent*>(Glow.Get()), static_cast<UStaticMeshComponent*>(Puffs.Get()), Drops.Get()})
	{
		One->SetupAttachment(RootComponent);
		MakeLight(*One, Priority);
		One->SetVisibility(false);
		Priority = Priority < 0 ? 1 : Priority + 1;
	}
	// The drops leave the place that they have in the file.
	Drops->SetBoundsScale(3.0f);

	Flicker = CreateDefaultSubobject<UPointLightComponent>(TEXT("Flicker"));
	Flicker->SetupAttachment(RootComponent);
	Flicker->SetMobility(EComponentMobility::Movable);
	Flicker->SetIntensityUnits(ELightUnits::Candelas);
	Flicker->SetAttenuationRadius(900.0f);
	Flicker->SetLightColor(FLinearColor(1.0f, 0.62f, 0.28f));
	Flicker->SetCastShadows(false);
	Flicker->SetVisibility(false);
}

void ACornicheEffects::BeginPlay()
{
	Super::BeginPlay();
	Effects = MakeUnique<corniche::RoadEffects>();
	Effects->clear();
	const int32 PuffPlaces = static_cast<int32>(corniche::Puffs::kCapacity), MarkPlaces = static_cast<int32>(corniche::TyreMarks::kCapacity), GlowPlaces = static_cast<int32>(corniche::Glow::kCapacity);
	const bool bPuffs = Fill(*Puffs, TEXT("Puff"), PuffPlaces), bMarks = Fill(*Marks, TEXT("Mark"), MarkPlaces), bGlow = Fill(*Glow, TEXT("Glow"), GlowPlaces);
	UStaticMesh* Rain = Shape(TEXT("Rain"));
	if (Rain) Drops->SetStaticMesh(Rain);
	if (!bPuffs || !bMarks || !bGlow || !Rain) UE_LOG(LogCorniche, Warning, TEXT("The shapes of smoke, marks and rain have not been imported: driving leaves nothing behind. Setup.bat makes them"));
	Sprites.SetNum(FMath::Max(PuffPlaces, GlowPlaces));
	Places.Reserve(FMath::Max3(PuffPlaces, MarkPlaces, GlowPlaces));
	if (GetWorld()->GetMapName().EndsWith(TEXT("Corniche"))) Road = UCornicheRouteAsset::Find();
}

void ACornicheEffects::Scrape(const FVector& Point, const FVector& Normal, const FVector& Velocity, double Impulse)
{
	if (!Effects) return;
	const corniche::Vec3 Away = CornicheConvert::Direction(Normal), Way = CornicheConvert::Point(Velocity);
	Effects->scrape(CornicheConvert::Point(Point), Away, Way - Away * corniche::dot(Way, Away), Impulse);
}

void ACornicheEffects::Tick(float DeltaSeconds)
{
	Super::Tick(DeltaSeconds);
	TRACE_CPUPROFILER_EVENT_SCOPE(Corniche_Effects);
	const APlayerController* Player = GetWorld()->GetFirstPlayerController();
	if (!Effects || !Player || !Player->PlayerCameraManager || DeltaSeconds <= 0.0f) return;
	const FMinimalViewInfo& View = Player->PlayerCameraManager->GetCameraCacheView();
	const ACornicheSky* Sky = ACornicheGame::Sky(GetWorld());
	ACornicheCar* Car = ACornicheGame::PlayerCar(GetWorld());
	const double Step = FMath::Min(static_cast<double>(DeltaSeconds), 0.1);
	if (Car != Followed.Get())
	{
		Followed = Car;
		Effects->jump();
	}

	const bool bDriving = Car && Car->GetVehicle()->IsRunning();
	Effects->setDetail(GDetail.GetValueOnGameThread());
	const corniche::VisualState Still;
	const corniche::VisualState& Shown = bDriving ? Car->GetVehicle()->Shown() : Still;
	if (bDriving)
	{
		// What cracks in the exhaust also burns there, when it is strong enough to reach the open air.
		const double Crack = Car->TakeCrack();
		const TArray<FVector>& Mouths = Car->Exhausts();
		if (Crack > 0.40 && Mouths.Num() > 0)
		{
			const FTransform& Body = Car->GetChassis()->GetComponentTransform();
			const FVector& Mouth = Mouths[FMath::RandHelper(Mouths.Num())];
			Effects->flash(CornicheConvert::Point(Body.TransformPosition(Mouth)), CornicheConvert::Direction(-Body.GetUnitAxis(EAxis::X)), Shown.velocity, (Crack - 0.25) / 0.75);
		}
		const corniche::Vec3 Wind = Sky ? Sky->Weather().wind : corniche::Vec3();
		Effects->update(Car->GetVehicle()->Specification(), Shown, Wind, Step);
		if (Road) Effects->splash(Car->GetVehicle()->Specification(), Shown, 0.0, Wind, Step);
	}

	// Positions are sent from a place near the eye that seldom changes: single precision is enough from there.
	const FVector Anchor(FMath::GridSnap(View.Location.X, 10000.0), FMath::GridSnap(View.Location.Y, 10000.0), FMath::GridSnap(View.Location.Z, 10000.0));
	const corniche::Vec3 Eye = CornicheConvert::Point(View.Location);
	Show(*Puffs, Anchor, static_cast<int32>(Effects->air().draw(Eye, Sprites.GetData(), Sprites.Num())), PuffsShown);
	const corniche::Vec3 EyeVelocity = bEyeKnown ? CornicheConvert::Point((View.Location - EyeBefore) / Step) : corniche::Vec3();
	Show(*Glow, Anchor, static_cast<int32>(Effects->fire().draw(Eye, EyeVelocity, kShutter * Step, Sprites.GetData(), Sprites.Num())), GlowShown);
	ShowMarks();

	corniche::Vec3 Middle;
	const double Light = Effects->fire().lamp(Middle);
	const bool bLit = Light > 2.0;
	if (Flicker->IsVisible() != bLit) Flicker->SetVisibility(bLit);
	if (bLit)
	{
		Flicker->SetWorldLocation(CornicheConvert::Point(Middle));
		Flicker->SetIntensity(static_cast<float>(Light));
	}
	ShowRain(View, bDriving ? Car : nullptr, Sky, Step);
	EyeBefore = View.Location;
	bEyeKnown = true;
}

void ACornicheEffects::Show(UInstancedStaticMeshComponent& Component, const FVector& Anchor, int32 Number, int32& Shown)
{
	const int32 Touched = FMath::Min(FMath::Max(Number, Shown), Component.GetNumInstances());
	Shown = Number;
	const bool bAny = Number > 0 && Touched > 0;
	if (Component.IsVisible() != bAny) Component.SetVisibility(bAny);
	if (Touched == 0) return;
	if (!Component.GetComponentLocation().Equals(Anchor, 1.0)) Component.SetWorldLocation(Anchor);
	Places.Reset();
	for (int32 i = 0; i < Touched; ++i)
	{
		Places.Add(i < Number ? Placed(Sprites[i], Anchor, 0.0) : kNowhere);
		if (i < Number) Tell(Component, i, Sprites[i]);
	}
	Component.BatchUpdateInstancesTransforms(0, Places, false, false, true);
	Send(Component);
}

void ACornicheEffects::ShowMarks()
{
	std::size_t First = 0, Changed = 0;
	const corniche::TyreMarks& Rubber = Effects->road();
	if (!Effects->road().changed(First, Changed) || Marks->GetNumInstances() == 0) return;
	if (!Marks->IsVisible()) Marks->SetVisibility(true);
	const std::size_t Room = corniche::TyreMarks::kCapacity;
	for (std::size_t Done = 0; Done < Changed;)
	{
		// The pieces lie in a ring: at most two runs without a gap.
		const std::size_t Start = (First + Done) % Room, Run = FMath::Min(Changed - Done, Room - Start);
		Places.Reset();
		for (std::size_t i = Start; i < Start + Run; ++i)
		{
			Places.Add(Placed(Rubber.piece(i), FVector::ZeroVector, kLift));
			Tell(*Marks, static_cast<int32>(i), Rubber.piece(i));
		}
		Marks->BatchUpdateInstancesTransforms(static_cast<int32>(Start), Places, false, false, true);
		Done += Run;
	}
	Send(*Marks);
}

void ACornicheEffects::ShowRain(const FMinimalViewInfo& View, const ACornicheCar* Car, const ACornicheSky* Sky, double DeltaSeconds)
{
	const double Rain = Sky ? Sky->Weather().rain : 0.0;
	const FVector Wind = Sky ? CornicheConvert::Point(Sky->Weather().wind) : FVector::ZeroVector;
	const FVector Falling = Wind * 0.8 - FVector(0.0, 0.0, 100.0 * kFall);
	Fallen += Falling * DeltaSeconds;

	corniche::Route::Shelter Shelter;
	if (Rain > 0.05 && Road && Road->Points().Num() > 1)
	{
		const corniche::Vec3 Eye = CornicheConvert::Point(View.Location);
		const corniche::Route Route = Road->Route();
		// After a jump the last answer is of no use.
		if (bEyeKnown && FVector::DistSquared(View.Location, EyeBefore) > FMath::Square(2000.0)) RoadSample = -1;
		const corniche::Route::Projection Nearest = Route.project(Eye, RoadSample);
		RoadSample = Nearest.index;
		Shelter = Route.shelter(Eye, Nearest, 0.8 * kBox);
	}
	const bool bRaining = Rain > 0.05 && Drops->GetStaticMesh() && (Shelter.mouth || !Shelter.covered);
	if (Drops->IsVisible() != bRaining) Drops->SetVisibility(bRaining);
	if (!bRaining) return;

	Drops->SetWorldLocation(View.Location);
	const auto Share = [](double Value) { return Value - FMath::FloorToDouble(Value); };
	const FVector Gone = (Fallen - View.Location) / (100.0 * kBox);
	// Between two pictures the eye has moved as well: a drop is a streak against the picture, not against the road.
	FVector Way = (Falling - (bEyeKnown ? (View.Location - EyeBefore) / DeltaSeconds : FVector::ZeroVector)) / 100.0;
	if (Way.SizeSquared() > FMath::Square(150.0)) Way = Falling / 100.0;
	Drops->SetCustomPrimitiveDataVector4(0, FVector4(Share(Gone.X), Share(Gone.Y), Share(Gone.Z), FMath::Min(1.0, 0.16 + 0.035 * Rain)));
	Drops->SetCustomPrimitiveDataVector4(4, FVector4(Way.X, Way.Y, Way.Z, kShutter * DeltaSeconds));
	FVector4 Body(0.0, 0.0, -1000.0, 0.0), Mouth(0.0, 0.0, 0.0, 1.0);
	if (Car)
	{
		const FTransform& Place = Car->GetChassis()->GetComponentTransform();
		const FVector Middle = (Place.TransformPosition(FVector(0.0, 0.0, 70.0)) - View.Location) / 100.0;
		Body = FVector4(Middle.X, Middle.Y, Middle.Z, FMath::DegreesToRadians(Place.Rotator().Yaw));
	}
	if (Shelter.mouth)
	{
		const FVector Out = CornicheConvert::Direction(Shelter.outwards);
		Mouth = FVector4(Out.X, Out.Y, Out.Z, FVector::DotProduct(View.Location - CornicheConvert::Point(Shelter.point), Out) / 100.0);
	}
	Drops->SetCustomPrimitiveDataVector4(8, Body);
	Drops->SetCustomPrimitiveDataVector4(12, Mouth);
}
