// The other cars on the road. corniche::Traffic decides where they go; here each has a rigid body that follows, so that the car of the player runs into something with the weight of a car.
#pragma once

#include "Corniche/Traffic.h"
#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "CornicheTraffic.generated.h"

class ACornicheCar;
class UCornicheChassisComponent;
class UCornicheRouteAsset;
class UPrimitiveComponent;
class UStaticMesh;
class UStaticMeshComponent;
struct FHitResult;

UCLASS()
class CORNICHE_API ACornicheTraffic : public AActor
{
	GENERATED_BODY()

public:
	ACornicheTraffic();

	virtual void BeginPlay() override;
	virtual void Tick(float DeltaSeconds) override;

private:
	/** Makes the bodies. They stay: nothing is made while the car drives. */
	void Provide(TConstArrayView<UStaticMesh*> Meshes);
	/** Takes a car off the road, or puts it somewhere else. */
	void Remove(int32 Index);
	void Put(int32 Index);
	/** Lets the body follow its driver, or leaves it to the physics. */
	void Move(int32 Index, const ACornicheCar& Player);
	void Free(int32 Index, bool bFree);
	void Show(int32 Index, double Night);

	UFUNCTION()
	void OnStruck(UPrimitiveComponent* HitComponent, AActor* OtherActor, UPrimitiveComponent* OtherComponent, FVector NormalImpulse, const FHitResult& Hit);

	UPROPERTY(Transient)
	TArray<TObjectPtr<UCornicheChassisComponent>> Bodies;

	UPROPERTY(Transient)
	TArray<TObjectPtr<UStaticMeshComponent>> Looks;

	UPROPERTY(Transient)
	TObjectPtr<UCornicheRouteAsset> Road;

	/** What a body has been told last. */
	struct FShown
	{
		uint32 Placed = 0;
		bool bOn = false, bFree = false;
		FVector4f Paint = FVector4f(-1.0f, 0.0f, 0.0f, 0.0f), Lamps = FVector4f(-1.0f, 0.0f, 0.0f, 0.0f);
	};
	TArray<FShown> Shown;
	TUniquePtr<corniche::Traffic> Traffic;
};
