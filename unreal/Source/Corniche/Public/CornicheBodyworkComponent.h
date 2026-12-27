// What one sees of the car: meshes, wheels, steering wheel, lamps, instruments, dents. It follows the simulation and changes nothing in it.
#pragma once

#include "Components/SceneComponent.h"
#include "Corniche/Damage.h"
#include "Corniche/Lamps.h"
#include "Corniche/VehicleSpec.h"
#include "CornicheTypes.h"
#include "CornicheBodyworkComponent.generated.h"

class UCornicheCarAsset;
class UCornicheVehicleComponent;
class UMaterialParameterCollection;
class UPointLightComponent;
class USpotLightComponent;
class UStaticMesh;
class UStaticMeshComponent;
struct FCornicheOrders;

UCLASS(ClassGroup = Corniche)
class CORNICHE_API UCornicheBodyworkComponent : public USceneComponent
{
	GENERATED_BODY()

public:
	UCornicheBodyworkComponent();

	/** Once, when the car enters the world. Plain shapes of the right sizes stand in for a car that has not been imported yet. */
	void Build(ECornicheModel Model, const corniche::VehicleSpec& Spec);

	/** At each picture, once the body has reached the place where the picture shows it. */
	void Show(const UCornicheVehicleComponent& Vehicle, const FCornicheOrders& Orders, const corniche::LampState& Lamps, double DeltaSeconds);

	/** Ends of the exhaust pipes, centimetres in the axes of the car; none for a car that has not been imported. */
	const TArray<FVector>& Exhausts() const;

	/** After an impact. */
	void Crush(const corniche::DamageModel& Damage);

private:
	/** Four wheels and four calipers, in the order of the simulation. */
	enum EPart : int32 { Shell, Cabin, Glass, Steering, PaddleLeft, PaddleRight, Wheel, Caliper = Wheel + corniche::kWheels, Count = Caliper + corniche::kWheels };

	/** `Mesh` may be null: the car has no such part. */
	void Add(int32 Which, UStaticMesh* Mesh, USceneComponent* Parent, const FVector& Place);
	void AddLights();
	/** Four numbers for the materials of one part, sent only when they change. `Row` 0 = Signals, 1 = Signals2 of Shaders/Materials.json. */
	void Tell(int32 Which, int32 Row, const FVector4f& Numbers);
	void MoveWheels(const UCornicheVehicleComponent& Vehicle);
	void MoveHands(const UCornicheVehicleComponent& Vehicle, const FCornicheOrders& Orders, double DeltaSeconds);

	UPROPERTY(Transient)
	TObjectPtr<UCornicheCarAsset> Car;

	/** One for each EPart; null for what this car does not have. */
	UPROPERTY(Transient)
	TArray<TObjectPtr<UStaticMeshComponent>> Parts;

	/** Headlamps: a long narrow beam and the light just in front of the car; then the red and the white of the rear lamps on the road. */
	UPROPERTY(Transient)
	TObjectPtr<USpotLightComponent> Beam;

	UPROPERTY(Transient)
	TObjectPtr<USpotLightComponent> Flood;

	UPROPERTY(Transient)
	TObjectPtr<UPointLightComponent> Tail;

	UPROPERTY(Transient)
	TObjectPtr<UPointLightComponent> Back;

	/** Where the dents are, for the materials. Only read by a car whose damage flag is set. */
	UPROPERTY(Transient)
	TObjectPtr<UMaterialParameterCollection> Dents;

	UPROPERTY()
	TObjectPtr<UStaticMesh> PlainBody;

	UPROPERTY()
	TObjectPtr<UStaticMesh> PlainWheel;

	/** A paddle: how often it has been pulled, and how long ago the last time. */
	struct FPull
	{
		uint32 Seen = 0;
		double Since = 1.0;
		double Shown = 0.0;
	};

	FVector4f Sent[Count][2];
	/** Turns the mesh of a wheel for the side it is on, before all other rotations. */
	FQuat Turn[corniche::kWheels];
	/** Angle of each wheel in the simulation at the last picture, and the one that was drawn. */
	double Spin[corniche::kWheels] = {}, Drawn[corniche::kWheels] = {};
	/** Left, then right; and where the paddles stand when nobody pulls them, from what carries them. */
	FPull Pulls[2];
	FVector Rest[2] = {FVector::ZeroVector, FVector::ZeroVector};
	double HighShown = 0.0;
	bool bCrushed = false;
};
