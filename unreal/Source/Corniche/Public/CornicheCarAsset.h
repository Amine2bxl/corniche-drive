// A car as Pipeline/corniche_cars made it: its meshes, and where its lamps, its exhausts and its steering column are. Filled by Content/Python/corniche/cars.py.
#pragma once

#include "CornicheTypes.h"
#include "Engine/DataAsset.h"
#include "CornicheCarAsset.generated.h"

class UStaticMesh;

USTRUCT(BlueprintType)
struct FCornicheCarPart
{
	GENERATED_BODY()

	/** shell, cabin, glass, steering, paddleleft, paddleright, wheelfront, wheelrear, caliper0 to caliper3 (front left, front right, rear left, rear right). */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = Car)
	FName Role;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = Car)
	TObjectPtr<UStaticMesh> Mesh;

	/** Where its origin stands. Wheels and calipers have theirs in the middle of the tyre and are put there by the simulation. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = Car)
	FVector Place = FVector::ZeroVector;
};

/** Centimetres from the point of the road between the axles: x forward, y to the right, z up. Lamps and exhausts: left, then right. A car without one of these lamps has an empty list. */
UCLASS(BlueprintType)
class CORNICHE_API UCornicheCarAsset : public UDataAsset
{
	GENERATED_BODY()

public:
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = Car)
	TArray<FCornicheCarPart> Parts;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = Lamps)
	TArray<FVector> FrontLamps;

	/** Lamps that are lit in daylight beside the headlamps. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = Lamps)
	TArray<FVector> DayLamps;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = Lamps)
	TArray<FVector> RearLamps;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = Lamps)
	TArray<FVector> BrakeLamps;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = Lamps)
	TArray<FVector> ReverseLamps;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = Car)
	TArray<FVector> Exhausts;

	/** Of the steering column, towards the driver. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = Steering)
	FVector SteeringAxis = FVector::BackwardVector;

	/** Upwards in the plane of the steering wheel. The paddles turn around it when they are pulled. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = Steering)
	FVector SteeringUp = FVector::UpVector;

	/** Paddles that turn with the steering wheel; otherwise they stay on the column. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = Steering)
	bool bPaddlesOnWheel = false;

	/** Nothing when the car has no such part. */
	const FCornicheCarPart* Part(FName Role) const;

	/** A car of this game, or nothing when it has not been imported yet. */
	static UCornicheCarAsset* Find(ECornicheModel Model);
};
