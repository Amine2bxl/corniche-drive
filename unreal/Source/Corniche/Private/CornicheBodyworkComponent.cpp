#include "CornicheBodyworkComponent.h"

#include "Components/PointLightComponent.h"
#include "Components/SpotLightComponent.h"
#include "Components/StaticMeshComponent.h"
#include "CornicheCarAsset.h"
#include "CornicheVehicleComponent.h"
#include "Engine/Scene.h"
#include "Engine/StaticMesh.h"
#include "Kismet/KismetMaterialLibrary.h"
#include "Materials/MaterialParameterCollection.h"
#include "Misc/PackageName.h"
#include "UObject/ConstructorHelpers.h"

#include <cmath>

namespace
{
/** Radians between two pictures. Drawn in larger steps, a wheel seems to stand still or to turn backwards, as in old films. */
constexpr double kLargestStep = 0.45;
/** A pulled paddle: radians around its edge on the column, centimetres towards the driver, seconds there and back. */
constexpr double kPullAngle = 0.085, kPullWay = 0.2, kPullTime = 0.2;
/** Both headlamps together, candelas: the beam when dipped, the beam when high, the light just in front of the car. */
constexpr double kDipped = 16000.0, kHigh = 90000.0, kNear = 2400.0;
/** Degrees below the horizon at which the beam points. */
constexpr double kDippedAim = 4.5, kHighAim = 0.8;

/** A lamp that is off. */
template <typename T>
T* Lamp(USceneComponent& Parent, const TCHAR* Name, const FVector& Place, float Reach, const FLinearColor& Colour, bool bShadow)
{
	T* Made = NewObject<T>(Parent.GetOwner(), Name);
	Made->SetupAttachment(&Parent);
	Made->SetMobility(EComponentMobility::Movable);
	Made->SetRelativeLocation(Place);
	Made->SetIntensityUnits(ELightUnits::Candelas);
	Made->SetIntensity(0.0f);
	Made->SetAttenuationRadius(Reach);
	Made->SetLightColor(Colour);
	Made->SetCastShadows(bShadow);
	Made->SetVisibility(false);
	return Made;
}

/** An unlit lamp costs nothing: the engine does not even look at it. */
void Shine(UPointLightComponent* Light, double Candelas)
{
	if (!Light) return;
	const bool bLit = Candelas > 0.5;
	if (Light->IsVisible() != bLit) Light->SetVisibility(bLit);
	if (bLit) Light->SetIntensity(static_cast<float>(Candelas));
}

/** Height of some lamps. */
double HeightOf(const TArray<FVector>* Lamps, double Otherwise)
{
	if (!Lamps || Lamps->IsEmpty()) return Otherwise;
	double Sum = 0.0;
	for (const FVector& One : *Lamps) Sum += One.Z;
	return Sum / Lamps->Num();
}
} // namespace

UCornicheBodyworkComponent::UCornicheBodyworkComponent()
{
	PrimaryComponentTick.bCanEverTick = false;
	static const ConstructorHelpers::FObjectFinder<UStaticMesh> Cube(TEXT("/Engine/BasicShapes/Cube.Cube")), Cylinder(TEXT("/Engine/BasicShapes/Cylinder.Cylinder"));
	PlainBody = Cube.Object;
	PlainWheel = Cylinder.Object;
}

void UCornicheBodyworkComponent::Add(int32 Which, UStaticMesh* Mesh, USceneComponent* Parent, const FVector& Place)
{
	if (!Mesh) return;
	UStaticMeshComponent* Made = NewObject<UStaticMeshComponent>(GetOwner(), *FString::Printf(TEXT("Part%d"), Which));
	Made->SetupAttachment(Parent);
	Made->SetMobility(EComponentMobility::Movable);
	Made->SetStaticMesh(Mesh);
	Made->SetRelativeLocation(Place);
	// What touches is the business of the chassis component.
	Made->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	Made->SetGenerateOverlapEvents(false);
	Made->SetCanEverAffectNavigation(false);
	// The materials can move the points of a dented car. Until then the engine draws it the fast way.
	Made->SetEvaluateWorldPositionOffset(false);
	Made->RegisterComponent();
	Parts[Which] = Made;
}

void UCornicheBodyworkComponent::Build(ECornicheModel Model, const corniche::VehicleSpec& Spec)
{
	Parts.Init(nullptr, Count);
	Car = UCornicheCarAsset::Find(Model);
	if (Car)
	{
		const auto Mesh = [this](const FString& Role) { const FCornicheCarPart* Part = Car->Part(FName(*Role)); return Part ? Part->Mesh.Get() : nullptr; };
		const auto Place = [this](const FString& Role) { const FCornicheCarPart* Part = Car->Part(FName(*Role)); return Part ? Part->Place : FVector::ZeroVector; };
		Add(Shell, Mesh(TEXT("shell")), this, Place(TEXT("shell")));
		Add(Cabin, Mesh(TEXT("cabin")), this, Place(TEXT("cabin")));
		Add(Glass, Mesh(TEXT("glass")), this, Place(TEXT("glass")));
		if (Parts[Glass]) Parts[Glass]->SetCastShadow(false);
		const FVector Column = Place(TEXT("steering"));
		Add(Steering, Mesh(TEXT("steering")), this, Column);
		const TCHAR* Paddles[] = {TEXT("paddleleft"), TEXT("paddleright")};
		const bool bTurning = Car->bPaddlesOnWheel && Parts[Steering];
		for (int32 i = 0; i < 2; ++i)
		{
			Rest[i] = Place(Paddles[i]) - (bTurning ? Column : FVector::ZeroVector);
			Add(PaddleLeft + i, Mesh(Paddles[i]), bTurning ? static_cast<USceneComponent*>(Parts[Steering].Get()) : this, Rest[i]);
		}
		for (int32 i = 0; i < corniche::kWheels; ++i)
		{
			Add(Wheel + i, Mesh(i < 2 ? TEXT("wheelfront") : TEXT("wheelrear")), this, FVector::ZeroVector);
			Add(Caliper + i, Mesh(FString::Printf(TEXT("caliper%d"), i)), this, FVector::ZeroVector);
			Turn[i] = corniche::sideOf(i) > 0.0 ? FQuat::Identity : FQuat(FVector::UpVector, UE_DOUBLE_PI);
		}
	}
	if (!Parts[Shell])
	{
		UE_LOG(LogCorniche, Warning, TEXT("This car has not been imported: plain shapes instead. Setup.bat makes the cars"));
		const bool bLow = Model == ECornicheModel::SVJ;
		Add(Shell, PlainBody, this, FVector(0.0, 0.0, bLow ? 55.0 : 72.0));
		if (Parts[Shell]) Parts[Shell]->SetRelativeScale3D(bLow ? FVector(4.9, 2.0, 0.75) : FVector(4.95, 1.9, 1.1));
	}
	for (int32 i = 0; i < corniche::kWheels; ++i)
	{
		if (Parts[Wheel + i]) continue;
		const corniche::TyreSpec& Tyre = Spec.axleOf(i).tyre;
		Add(Wheel + i, PlainWheel, this, FVector::ZeroVector);
		if (Parts[Wheel + i]) Parts[Wheel + i]->SetRelativeScale3D(FVector(2.0 * Tyre.radius, 2.0 * Tyre.radius, Tyre.width));
		Turn[i] = FQuat(FVector::XAxisVector, UE_DOUBLE_HALF_PI); // the engine's cylinder stands upright
	}
	const TCHAR* Package = TEXT("/Game/Generated/Materials/MPC_CarDents");
	if (FPackageName::DoesPackageExist(Package)) Dents = LoadObject<UMaterialParameterCollection>(nullptr, TEXT("/Game/Generated/Materials/MPC_CarDents.MPC_CarDents"));
	AddLights();
}

void UCornicheBodyworkComponent::AddLights()
{
	const UStaticMeshComponent* Body = Parts[Shell];
	if (!Body) return;
	// Just outside the body, so that the car does not stand in its own light. One light for both lamps: seen from the seat or from behind the two shadows would be one.
	const FBox Box = Body->GetStaticMesh()->GetBoundingBox().TransformBy(Body->GetRelativeTransform());
	const FVector Nose(Box.Max.X + 4.0, 0.0, HeightOf(Car ? &Car->FrontLamps : nullptr, 62.0)), Rear(Box.Min.X - 6.0, 0.0, HeightOf(Car ? &Car->RearLamps : nullptr, 78.0));
	const FLinearColor White(1.0f, 0.955f, 0.90f), Red(1.0f, 0.018f, 0.008f);
	Beam = Lamp<USpotLightComponent>(*this, TEXT("Beam"), Nose, 25000.0f, White, true);
	Beam->SetInnerConeAngle(1.0f);
	Beam->SetOuterConeAngle(11.0f);
	Beam->SetRelativeRotation(FRotator(-kDippedAim, 0.0, 0.0));
	Flood = Lamp<USpotLightComponent>(*this, TEXT("Flood"), Nose, 4500.0f, White, true);
	Flood->SetInnerConeAngle(8.0f);
	Flood->SetOuterConeAngle(50.0f);
	Flood->SetRelativeRotation(FRotator(-14.0, 0.0, 0.0));
	Tail = Lamp<UPointLightComponent>(*this, TEXT("Tail"), Rear, 700.0f, Red, false);
	Back = Lamp<UPointLightComponent>(*this, TEXT("Back"), Rear, 900.0f, White, false);
	Beam->RegisterComponent();
	Flood->RegisterComponent();
	Tail->RegisterComponent();
	Back->RegisterComponent();
}

void UCornicheBodyworkComponent::Tell(int32 Which, int32 Row, const FVector4f& Numbers)
{
	if (!Parts.IsValidIndex(Which) || !Parts[Which] || Sent[Which][Row] == Numbers) return;
	Sent[Which][Row] = Numbers;
	Parts[Which]->SetCustomPrimitiveDataVector4(4 * Row, FVector4(Numbers.X, Numbers.Y, Numbers.Z, Numbers.W));
}

void UCornicheBodyworkComponent::MoveWheels(const UCornicheVehicleComponent& Vehicle)
{
	for (int32 i = 0; i < corniche::kWheels; ++i)
	{
		corniche::VisualWheel Shown = Vehicle.Shown().wheels[i];
		Drawn[i] = std::remainder(Drawn[i] + FMath::Clamp(Shown.spin - Spin[i], -kLargestStep, kLargestStep), 2.0 * UE_DOUBLE_PI);
		Spin[i] = Shown.spin;
		Shown.spin = Drawn[i];
		const corniche::WheelPose Pose = corniche::wheelPose(Vehicle.Specification(), i, Shown);
		const FVector Centre = CornicheConvert::Point(Pose.position);
		if (Parts[Wheel + i]) Parts[Wheel + i]->SetRelativeLocationAndRotation(Centre, CornicheConvert::Rotation(Pose.rotation) * Turn[i]);
		if (Parts[Caliper + i]) Parts[Caliper + i]->SetRelativeLocationAndRotation(Centre, CornicheConvert::Rotation(Pose.upright));
		// The disc only shows its heat in steps that nobody sees.
		Tell(Wheel + i, 0, FVector4f(4.0f * FMath::RoundToFloat(static_cast<float>(0.25 * Shown.discTemperature)), 0.0f, 0.0f, 0.0f));
	}
}

void UCornicheBodyworkComponent::MoveHands(const UCornicheVehicleComponent& Vehicle, const FCornicheOrders& Orders, double DeltaSeconds)
{
	if (!Car) return;
	// Seen from the seat, a positive angle around this axis takes the top of the wheel to the right.
	if (Parts[Steering]) Parts[Steering]->SetRelativeRotation(FQuat(Car->SteeringAxis, -Vehicle.Shown().steeringWheel));
	const uint32 Asked[2] = {Orders.ShiftsDown, Orders.ShiftsUp};
	for (int32 i = 0; i < 2; ++i)
	{
		FPull& Pull = Pulls[i];
		Pull.Since = Pull.Seen == Asked[i] ? Pull.Since + DeltaSeconds : 0.0;
		Pull.Seen = Asked[i];
		const double Share = Pull.Since < kPullTime ? FMath::Sin(UE_DOUBLE_PI * Pull.Since / kPullTime) : 0.0;
		if (!Parts[PaddleLeft + i] || Share == Pull.Shown) continue;
		Pull.Shown = Share;
		Parts[PaddleLeft + i]->SetRelativeLocationAndRotation(Rest[i] + Car->SteeringAxis * (kPullWay * Share), FQuat(Car->SteeringUp, (i == 0 ? -kPullAngle : kPullAngle) * Share));
	}
}

void UCornicheBodyworkComponent::Show(const UCornicheVehicleComponent& Vehicle, const FCornicheOrders& Orders, const corniche::LampState& Lamps, double DeltaSeconds)
{
	if (Parts.IsEmpty()) return;
	MoveWheels(Vehicle);
	MoveHands(Vehicle, Orders, DeltaSeconds);

	const corniche::VisualState& Shown = Vehicle.Shown();
	const corniche::Telemetry& Readout = Vehicle.Readout();
	const auto F = [](double Value) { return static_cast<float>(Value); };
	const float Hurt = bCrushed ? 1.0f : 0.0f;

	// A lamp that a car does not have shines in the one that does its work: daytime light in the headlamp, brakes in the rear lamp.
	const double Front = FMath::Max3(Lamps.dipped, 1.5 * Lamps.high, Car && Car->DayLamps.IsEmpty() ? 0.3 * Lamps.day : 0.0);
	const double Rear = Lamps.rear + (Car && Car->BrakeLamps.IsEmpty() ? 5.0 * Lamps.brake : 0.0);
	const FVector4f Lit(F(Front), F(Lamps.left), F(Lamps.right), F(Rear)), LitToo(F(Lamps.brake), F(Lamps.reverse), F(Lamps.day), Hurt);
	for (const int32 Part : {Shell, Glass})
	{
		Tell(Part, 0, Lit);
		Tell(Part, 1, LitToo);
	}

	double Pressure = 0.0;
	for (const corniche::WheelTelemetry& One : Readout.wheels) Pressure = FMath::Max(Pressure, One.brakePressure);
	const int32 Panel = (Lamps.leftArrow ? 1 : 0) + (Lamps.rightArrow ? 2 : 0) + (Lamps.high > 0.5 ? 4 : 0) + (Readout.absActive || Readout.tractionActive || Readout.stabilityActive ? 8 : 0);
	const FVector4f Dials(F(3.6 * Shown.speed), F(Shown.engineRpm), static_cast<float>(Readout.gear), static_cast<float>(Panel));
	const FVector4f Bars(F(Shown.engineLoad), F(Pressure), F(Shown.boost), Hurt);
	Tell(Cabin, 0, Dials);
	Tell(Cabin, 1, Bars);
	Tell(Steering, 0, Dials);
	Tell(Steering, 1, FVector4f(Bars.X, Bars.Y, Bars.Z, 0.0f));

	Shine(Beam, FMath::Max(kDipped * Lamps.dipped, kHigh * Lamps.high));
	Shine(Flood, kNear * FMath::Max(Lamps.dipped, Lamps.high));
	Shine(Tail, 18.0 * Lamps.rear + 190.0 * Lamps.brake);
	Shine(Back, 600.0 * Lamps.reverse);
	if (Beam && Lamps.high != HighShown)
	{
		HighShown = Lamps.high;
		Beam->SetRelativeRotation(FRotator(-FMath::Lerp(kDippedAim, kHighAim, HighShown), 0.0, 0.0));
	}
}

const TArray<FVector>& UCornicheBodyworkComponent::Exhausts() const
{
	static const TArray<FVector> None;
	return Car ? Car->Exhausts : None;
}

void UCornicheBodyworkComponent::Crush(const corniche::DamageModel& Damage)
{
	if (!Dents || !Car) return;
	for (int32 i = 0; i < static_cast<int32>(corniche::DamageModel::kDents); ++i)
	{
		const corniche::Dent One = i < static_cast<int32>(Damage.size()) ? Damage.dent(i) : corniche::Dent();
		const FVector Place = CornicheConvert::Direction(One.point), Push = CornicheConvert::Direction(One.direction * One.depth); // metres, in the axes of the mesh
		UKismetMaterialLibrary::SetVectorParameterValue(this, Dents, *FString::Printf(TEXT("Places%d"), i), FLinearColor(static_cast<float>(Place.X), static_cast<float>(Place.Y), static_cast<float>(Place.Z), static_cast<float>(One.radius)));
		UKismetMaterialLibrary::SetVectorParameterValue(this, Dents, *FString::Printf(TEXT("Pushes%d"), i), FLinearColor(static_cast<float>(Push.X), static_cast<float>(Push.Y), static_cast<float>(Push.Z), 0.0f));
	}
	bCrushed = Damage.size() > 0;
	for (const int32 Part : {Shell, Cabin, Glass})
	{
		if (Parts.IsValidIndex(Part) && Parts[Part]) Parts[Part]->SetEvaluateWorldPositionOffset(bCrushed);
	}
}
