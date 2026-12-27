// Rules of the game: which car, where it starts, and our sky over a map that has no sun.
#pragma once

#include "Corniche/Session.h"
#include "CornicheTypes.h"
#include "GameFramework/GameModeBase.h"
#include "CornicheGame.generated.h"

class ACornicheCar;
class ACornicheEffects;
class ACornicheSky;
class AController;
class APawn;
class SCornicheCurtain;
class UCornicheCarAsset;
class UWorld;

UCLASS()
class CORNICHE_API ACornicheGame : public AGameModeBase
{
	GENERATED_BODY()

public:
	ACornicheGame();

	/** Changes the car of the player on the spot. */
	ACornicheCar* UseCar(ECornicheModel Model);

	/** The world is ready and the player may drive. */
	bool IsOpen() const { return Loading.isOpen(); }

	static ACornicheCar* PlayerCar(const UWorld* World);
	static ACornicheSky* Sky(const UWorld* World);
	static ACornicheEffects* Effects(const UWorld* World);

	virtual void StartPlay() override;
	virtual void Tick(float DeltaSeconds) override;
	virtual void EndPlay(const EEndPlayReason::Type EndPlayReason) override;
	virtual APawn* SpawnDefaultPawnFor_Implementation(AController* NewPlayer, AActor* StartSpot) override;
	virtual APawn* SpawnDefaultPawnAtTransform_Implementation(AController* NewPlayer, const FTransform& SpawnTransform) override;

private:
	void Load(float DeltaSeconds);

	UPROPERTY(Transient)
	TArray<TObjectPtr<UCornicheCarAsset>> Garage;

	ECornicheModel Model = ECornicheModel::SVJ;
	/** The next car takes the place of one that is already in the world. */
	bool bOnTheSpot = false;
	/** Metres along the road, where the next car starts otherwise. */
	double StartAt = 0.0;

	corniche::Curtain Loading;
	TSharedPtr<SCornicheCurtain> Curtain;
	FString Doing;
	double Begun = 0.0;
};
