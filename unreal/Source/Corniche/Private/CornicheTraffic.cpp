#include "CornicheTraffic.h"

#include "Components/SceneComponent.h"
#include "Components/StaticMeshComponent.h"
#include "CornicheCar.h"
#include "CornicheChassisComponent.h"
#include "CornicheGame.h"
#include "CornicheLampsAsset.h"
#include "CornicheRouteAsset.h"
#include "CornicheRun.h"
#include "CornicheSky.h"
#include "CornicheTypes.h"
#include "CornicheVehicleComponent.h"
#include "Engine/EngineTypes.h"
#include "Engine/HitResult.h"
#include "Engine/StaticMesh.h"
#include "Engine/World.h"
#include "HAL/IConsoleManager.h"
#include "Misc/PackageName.h"
#include "ProfilingDebugging/CpuProfilerTrace.h"

namespace
{
TAutoConsoleVariable<int32> GCars(TEXT("Corniche.Traffic"), 24, TEXT("How many other cars drive around the player, 0 to 24"));

constexpr float kMass = 2000.0f;
/** How fast a body makes up for what it lags behind its driver, 1/s. */
constexpr double kFollow = 6.0;
/** A body further away than that from where it should be is put there, centimetres. */
constexpr double kLost = 400.0;

UStaticMesh* Drawn(const TCHAR* Name)
{
	const FString Package = FString::Printf(TEXT("/Game/Generated/World/Traffic/SM_%s"), Name);
	return FPackageName::DoesPackageExist(Package) ? LoadObject<UStaticMesh>(nullptr, *FString::Printf(TEXT("%s.SM_%s"), *Package, Name)) : nullptr;
}
} // namespace

ACornicheTraffic::ACornicheTraffic()
{
	// Before the physics: the bodies get their speed for this picture.
	PrimaryActorTick.bCanEverTick = true;
	PrimaryActorTick.TickGroup = TG_PrePhysics;
#if WITH_EDITORONLY_DATA
	bIsSpatiallyLoaded = false;
#endif
	SetRootComponent(CreateDefaultSubobject<USceneComponent>(TEXT("Root")));
	RootComponent->SetMobility(EComponentMobility::Movable);
}

void ACornicheTraffic::BeginPlay()
{
	Super::BeginPlay();
	Road = UCornicheRouteAsset::Find();
	// In the order of Pipeline/corniche_world/traffic.py.
	UStaticMesh* Meshes[corniche::Traffic::kKinds] = {Drawn(TEXT("Range")), Drawn(TEXT("Etron")), Drawn(TEXT("Jaguar"))};
	if (!Road || Road->Points().Num() < 2 || !Meshes[0] || !Meshes[1] || !Meshes[2])
	{
		UE_LOG(LogCorniche, Warning, TEXT("The other cars have not been imported: the road is empty. Setup.bat makes them"));
		SetActorTickEnabled(false);
		return;
	}
	Traffic = MakeUnique<corniche::Traffic>();
	Traffic->setup(Road->Route(), 77);
	if (const UCornicheLampsAsset* Lamps = UCornicheLampsAsset::Find()) Traffic->setTowns(Lamps->Lamps().GetData(), Lamps->Lamps().Num());
	Provide(Meshes);
}

void ACornicheTraffic::Provide(TConstArrayView<UStaticMesh*> Meshes)
{
	for (int32 i = 0; i < corniche::Traffic::kMost; ++i)
	{
		const int32 Kind = Traffic->car(i).kind;
		const corniche::TrafficShape Size = corniche::Traffic::shape(Kind);
		const double Long = 100.0 * Size.halfLength, Wide = 100.0 * Size.halfWidth, High = 100.0 * Size.height;
		// Down to the road: a struck car lies on this box, and must not sink to its axles.
		const FBox Boxes[] = {
			FBox(FVector(-0.90 * Long, -Wide, 2.0), FVector(0.88 * Long, Wide, 0.60 * High)),
			FBox(FVector(-Long, -0.80 * Wide, 20.0), FVector(Long, 0.80 * Wide, 0.55 * High)),
			FBox(FVector(-0.80 * Long, -0.70 * Wide, 0.60 * High), FVector(0.30 * Long, 0.70 * Wide, High)),
		};
		UCornicheChassisComponent* Body = NewObject<UCornicheChassisComponent>(this);
		Body->SetBoxes(Boxes, 0.65f, false);
		// Felt by the physics, never found by a ray: the wheels of the player look for the road, not for a bonnet to climb.
		Body->SetCollisionEnabled(ECollisionEnabled::NoCollision);
		Body->SetCollisionObjectType(ECC_Vehicle);
		Body->SetCollisionResponseToAllChannels(ECR_Ignore);
		Body->SetCollisionResponseToChannel(ECC_Vehicle, ECR_Block);
		Body->RegisterComponent();
		Body->SetMassOverrideInKg(NAME_None, kMass, true);
		Body->OnComponentHit.AddDynamic(this, &ACornicheTraffic::OnStruck);
		Bodies.Add(Body);

		UStaticMeshComponent* Look = NewObject<UStaticMeshComponent>(this);
		Look->SetupAttachment(Body);
		Look->SetMobility(EComponentMobility::Movable);
		Look->SetStaticMesh(Meshes[Kind]);
		Look->SetCollisionEnabled(ECollisionEnabled::NoCollision);
		Look->SetGenerateOverlapEvents(false);
		Look->SetCanEverAffectNavigation(false);
		Look->SetVisibility(false);
		Look->RegisterComponent();
		Looks.Add(Look);
		Shown.Add(FShown());
	}
}

void ACornicheTraffic::Remove(int32 Index)
{
	UCornicheChassisComponent* Body = Bodies[Index];
	Looks[Index]->SetVisibility(false);
	Body->SetSimulatePhysics(false);
	Body->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	Shown[Index].bOn = false;
}

void ACornicheTraffic::Put(int32 Index)
{
	const corniche::TrafficCar& Car = Traffic->car(Index);
	UCornicheChassisComponent* Body = Bodies[Index];
	const FVector Where = CornicheConvert::Point(Car.position);
	const FQuat Turned = CornicheConvert::Rotation(Car.rotation);
	Free(Index, false);
	if (!Shown[Index].bOn)
	{
		Body->SetWorldLocationAndRotation(Where, Turned, false, nullptr, ETeleportType::ResetPhysics);
		Body->SetCollisionEnabled(ECollisionEnabled::PhysicsOnly);
		Body->SetSimulatePhysics(true);
		Looks[Index]->SetVisibility(true);
	}
	Body->SetWorldLocationAndRotation(Where, Turned, false, nullptr, ETeleportType::TeleportPhysics);
	Body->SetPhysicsLinearVelocity(CornicheConvert::Point(Car.velocity));
	Body->SetPhysicsAngularVelocityInRadians(FVector::ZeroVector);
	Shown[Index].bOn = true;
	Shown[Index].Placed = Car.placed;
}

void ACornicheTraffic::Free(int32 Index, bool bFree)
{
	if (Shown[Index].bFree == bFree) return;
	// A driver knows the road. A car without one falls on it, and against what stands beside it.
	Bodies[Index]->SetEnableGravity(bFree);
	Bodies[Index]->SetCollisionResponseToChannel(ECC_WorldStatic, bFree ? ECR_Block : ECR_Ignore);
	Shown[Index].bFree = bFree;
}

void ACornicheTraffic::Move(int32 Index, const ACornicheCar& Player)
{
	const corniche::TrafficCar& Car = Traffic->car(Index);
	UCornicheChassisComponent* Body = Bodies[Index];
	Free(Index, Car.loose);
	if (Car.loose) return;
	const FTransform& Now = Body->GetComponentTransform();
	const FVector Behind = CornicheConvert::Point(Car.position) - Now.GetLocation();
	if (Behind.SizeSquared() > FMath::Square(kLost)) { Put(Index); return; }
	// About to touch: from here on only the physics may change its speed, or the blow would be taken back before anybody hears of it.
	const FTransform& Other = Player.GetChassis()->GetComponentTransform();
	if (Traffic->closeTo(Index, CornicheConvert::Point(Other.GetLocation()), CornicheConvert::Rotation(Other.GetRotation()), Player.GetVehicle()->Shown().velocity)) return;
	FQuat Turn = CornicheConvert::Rotation(Car.rotation) * Now.GetRotation().Inverse();
	Turn.EnforceShortestArcWith(FQuat::Identity);
	Body->SetPhysicsLinearVelocity(CornicheConvert::Point(Car.velocity) + kFollow * Behind);
	Body->SetPhysicsAngularVelocityInRadians(1.5 * kFollow * Turn.ToRotationVector());
}

void ACornicheTraffic::Show(int32 Index, double Night)
{
	const corniche::TrafficCar& Car = Traffic->car(Index);
	const corniche::Vec3 Paint = corniche::Traffic::paint(Car.paint);
	// The numbers Signals and Signals2 of Shaders/Traffic.hlsl.
	const FVector4f Colour(static_cast<float>(Paint.x), static_cast<float>(Paint.y), static_cast<float>(Paint.z), static_cast<float>(Car.brake));
	const FVector4f Lamps(static_cast<float>(FMath::Max(Car.tunnel ? 1.0 : 0.0, corniche::smoothStep(0.25, 0.50, Night + 0.10 * (Car.seed - 0.5)))), static_cast<float>(Car.seed), 0.0f, 0.0f);
	if (!Colour.Equals(Shown[Index].Paint, 0.01f))
	{
		Looks[Index]->SetCustomPrimitiveDataVector4(0, FVector4(Colour));
		Shown[Index].Paint = Colour;
	}
	if (!Lamps.Equals(Shown[Index].Lamps, 0.01f))
	{
		Looks[Index]->SetCustomPrimitiveDataVector4(4, FVector4(Lamps));
		Shown[Index].Lamps = Lamps;
	}
}

void ACornicheTraffic::Tick(float DeltaSeconds)
{
	Super::Tick(DeltaSeconds);
	TRACE_CPUPROFILER_EVENT_SCOPE(Corniche_Traffic);
	ACornicheCar* Player = ACornicheGame::PlayerCar(GetWorld());
	if (!Traffic || !Player || !Player->GetVehicle()->IsRunning() || DeltaSeconds <= 0.0f) return;
	corniche::TrafficPlayer Seen;
	if (!Player->WhereOnRoad(Seen.place))
	{
		// It has just been put there: two bodies in one place would fly apart.
		Seen.place = Road->Route().project(CornicheConvert::Point(Player->GetChassis()->GetComponentLocation()), -1);
		Traffic->clear(Seen.place);
	}
	const corniche::RoutePoint Here = Road->Route().at(Seen.place.distance);
	const corniche::Vec3 Velocity = Player->GetVehicle()->Shown().velocity;
	Seen.along = corniche::dot(Velocity, Here.tangent);

	const UCornicheRun* Runs = GetWorld()->GetSubsystem<UCornicheRun>();
	Traffic->setCount(Runs && Runs->WantsEmptyRoad() ? 0 : GCars.GetValueOnGameThread());
	for (int32 i = 0; i < Bodies.Num(); ++i)
	{
		if (!Traffic->car(i).loose) continue;
		const FTransform& Now = Bodies[i]->GetComponentTransform();
		Traffic->carry(i, CornicheConvert::Point(Now.GetLocation()), CornicheConvert::Rotation(Now.GetRotation()), CornicheConvert::Point(Bodies[i]->GetPhysicsLinearVelocity()));
	}
	Traffic->update(Seen, DeltaSeconds);

	const ACornicheSky* Sky = ACornicheGame::Sky(GetWorld());
	const double Night = Sky ? Sky->Night() : 0.0;
	for (int32 i = 0; i < Bodies.Num(); ++i)
	{
		const corniche::TrafficCar& Car = Traffic->car(i);
		if (!Car.on)
		{
			if (Shown[i].bOn) Remove(i);
			continue;
		}
		if (!Shown[i].bOn || Shown[i].Placed != Car.placed) Put(i);
		else Move(i, *Player);
		Show(i, Night);
	}
	// The autopilot sees them too. It always drives along the road.
	const corniche::Traffic::Lead Lead = Traffic->ahead(Seen.place.distance, Seen.place.lateral, 1);
	Player->SetSpeedLimit(Lead.gap < 90.0 ? corniche::Traffic::following(Lead, FMath::Max(0.0, Seen.along)) : 1000.0);
}

void ACornicheTraffic::OnStruck(UPrimitiveComponent* HitComponent, AActor* OtherActor, UPrimitiveComponent* OtherComponent, FVector NormalImpulse, const FHitResult& Hit)
{
	const int32 Index = Bodies.IndexOfByPredicate([HitComponent](const TObjectPtr<UCornicheChassisComponent>& Body) { return Body.Get() == HitComponent; });
	if (Index != INDEX_NONE && !Traffic->car(Index).loose && (OtherActor == this || Cast<ACornicheCar>(OtherActor))) Traffic->strike(Index);
}
