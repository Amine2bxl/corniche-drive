// The light of the streets by night, and that of the tunnels at any hour. The lamps nearest to the eye are lights of the engine, handed from one lamp to the next as the car drives; the other thousands
// light the streets through one pass over the picture (Shaders/Lamps.hlsl). Seen from afar each lamp is a point of light (Halo.hlsl), and a column on the sea (Glitter.hlsl).
#pragma once

#include "Corniche/LampPool.h"
#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "CornicheLamps.generated.h"

class UCornicheLampsAsset;
class UMaterialParameterCollection;
class UPointLightComponent;
class UPostProcessComponent;
class USpotLightComponent;
class UStaticMeshComponent;
struct FMinimalViewInfo;

UCLASS()
class CORNICHE_API ACornicheLamps : public AActor
{
	GENERATED_BODY()

public:
	ACornicheLamps();

	virtual void BeginPlay() override;
	virtual void Tick(float DeltaSeconds) override;

private:
	/** Makes the lights that the profile asks for. They stay: nothing is made while the car drives. */
	void Provide(int32 Number);
	/** Puts a light where its lamp is, as strong as its share. */
	void Shine(int32 Index, double Lit);
	void ShowPoints(const FMinimalViewInfo& View, double Lit);

	/** Every lamp as a point of light. */
	UPROPERTY(VisibleAnywhere, Category = Lamps)
	TObjectPtr<UStaticMeshComponent> Halos;

	/** What the sea mirrors of them. */
	UPROPERTY(VisibleAnywhere, Category = Lamps)
	TObjectPtr<UStaticMeshComponent> Glitter;

	/** Holds the pass over the picture. */
	UPROPERTY(VisibleAnywhere, Category = Lamps)
	TObjectPtr<UPostProcessComponent> Pass;

	/** One of each for every place of the pool: lamps with a cone take the first, lanterns the second. */
	UPROPERTY(Transient)
	TArray<TObjectPtr<USpotLightComponent>> Beams;

	UPROPERTY(Transient)
	TArray<TObjectPtr<UPointLightComponent>> Globes;

	UPROPERTY(Transient)
	TObjectPtr<UCornicheLampsAsset> Lamps;

	/** Tells the materials up to where lamps are real lights. */
	UPROPERTY(Transient)
	TObjectPtr<UMaterialParameterCollection> Shared;

	/** What a light has been told last. */
	struct FShown
	{
		int32 Lamp = -1;
		float Candelas = -1.0f;
		bool bShadow = false;
	};
	TArray<FShown> Shown;
	TUniquePtr<corniche::LampPool> Pool;
	float PixelShown = 0.0f;
};
