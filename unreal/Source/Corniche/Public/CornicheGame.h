// Rules of the game: which car, where it starts, and our sky over a map that has no sun.
#pragma once

#include "CornicheTypes.h"
#include "GameFramework/GameModeBase.h"
#include "CornicheGame.generated.h"

class ACornicheCar;
class ACornicheEffects;
class ACornicheSky;
class UCornicheCarAsset;

UCLASS()
class CORNICHE_API ACornicheGame : public AGameModeBase
{
	GENERATED_BODY()

public:
	ACornicheGame();

	/** Changes the car of the player on the spot. */
	ACornicheCar* UseCar(ECornicheModel Model);

	static ACornicheCar* PlayerCar(const UWorld* World);
	static ACornicheSky* Sky(const UWorld* World);
	static ACornicheEffects* Effects(const UWorld* World);

	virtual void StartPlay() override;
	virtual void Tick(float DeltaSeconds) override;
	virtual APawn* SpawnDefaultPawnFor_Implementation(AController* NewPlayer, AActor* StartSpot) override;
	virtual APawn* SpawnDefaultPawnAtTransform_Implementation(AController* NewPlayer, const FTransform& SpawnTransform) override;

private:
	UPROPERTY(Transient)
	TArray<TObjectPtr<UCornicheCarAsset>> Garage;

	ECornicheModel Model = ECornicheModel::SVJ;
};
