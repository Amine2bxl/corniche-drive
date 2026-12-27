// What driving leaves in the air and on the road, and the rain around the eye. The core moves the smoke, the water, the dust, the rubber and the sparks; this actor hands its rectangles to the renderer.
// Each kind is one mesh with a fixed number of places: a handful of draw calls whatever happens, and nothing is made or freed while the car drives.
// Not Niagara: the behaviour follows from the tyres of the simulation, it is tested without the engine, and the same shaders draw the check pictures (Pipeline/corniche_preview).
#pragma once

#include "Corniche/Effects.h"
#include "CornicheTypes.h"
#include "GameFramework/Actor.h"
#include "CornicheEffects.generated.h"

class ACornicheCar;
class ACornicheSky;
class UCornicheRouteAsset;
class UInstancedStaticMeshComponent;
class UPointLightComponent;
class UStaticMeshComponent;
struct FMinimalViewInfo;

UCLASS()
class CORNICHE_API ACornicheEffects : public AActor
{
	GENERATED_BODY()

public:
	ACornicheEffects();

	/** Metal that rubs against something hard: centimetres, `Normal` away from the obstacle, `Velocity` of the car in cm/s, `Impulse` in N s. */
	void Scrape(const FVector& Point, const FVector& Normal, const FVector& Velocity, double Impulse);

	virtual void BeginPlay() override;
	virtual void Tick(float DeltaSeconds) override;

private:
	/** Rectangles of the core to instances of a component. Those that were shown at the last picture and are not needed any more disappear. */
	void Show(UInstancedStaticMeshComponent& Component, const FVector& Anchor, int32 Number, int32& Shown);
	void ShowMarks();
	void ShowRain(const FMinimalViewInfo& View, const ACornicheCar* Car, const ACornicheSky* Sky, double DeltaSeconds);

	/** Smoke, spray and dust. */
	UPROPERTY(VisibleAnywhere, Category = Effects)
	TObjectPtr<UInstancedStaticMeshComponent> Puffs;

	/** Rubber on the road. */
	UPROPERTY(VisibleAnywhere, Category = Effects)
	TObjectPtr<UInstancedStaticMeshComponent> Marks;

	/** Sparks and flames. */
	UPROPERTY(VisibleAnywhere, Category = Effects)
	TObjectPtr<UInstancedStaticMeshComponent> Glow;

	/** Always the same drops, in a box around the eye. Their material moves them. */
	UPROPERTY(VisibleAnywhere, Category = Effects)
	TObjectPtr<UStaticMeshComponent> Drops;

	/** What sparks and flames send onto the road. */
	UPROPERTY(VisibleAnywhere, Category = Effects)
	TObjectPtr<UPointLightComponent> Flicker;

	/** The road: it knows where the tunnels are. */
	UPROPERTY(Transient)
	TObjectPtr<UCornicheRouteAsset> Road;

	TWeakObjectPtr<ACornicheCar> Followed;
	TUniquePtr<corniche::RoadEffects> Effects;
	/** Room for one picture, kept from one to the next. */
	TArray<corniche::Sprite> Sprites;
	TArray<FTransform> Places;
	int32 PuffsShown = 0, GlowShown = 0;
	/** How far the drops have fallen and the wind has carried them, centimetres. */
	FVector Fallen = FVector::ZeroVector;
	FVector EyeBefore = FVector::ZeroVector;
	/** Sample of the road nearest to the eye at the last picture, -1 to look for it everywhere. */
	int32 RoadSample = -1;
	bool bEyeKnown = false;
};
