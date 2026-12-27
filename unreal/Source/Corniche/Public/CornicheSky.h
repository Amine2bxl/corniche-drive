// The light of the day and of the night, the rain and the water on the road. The core says where the sun stands and what the weather does; this actor turns it into lights, air and
// numbers that the materials read.
#pragma once

#include "Corniche/Vehicle.h"
#include "Corniche/Weather.h"
#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "CornicheSky.generated.h"

class UDirectionalLightComponent;
class UExponentialHeightFogComponent;
class UMaterialParameterCollection;
class UPostProcessComponent;
class USkyAtmosphereComponent;
class USkyLightComponent;
class UStaticMeshComponent;
class UVolumetricCloudComponent;

UCLASS()
class CORNICHE_API ACornicheSky : public AActor
{
	GENERATED_BODY()

public:
	ACornicheSky();

	/** Local time in Monaco, hours. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = Sky, meta = (ClampMin = "0", ClampMax = "24"))
	double Hour = 17.5;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = Sky)
	int32 Month = 9;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = Sky)
	int32 Day = 12;

	/** How many times faster than a clock the day goes. Zero holds the light still. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = Sky)
	double Pace = 0.0;

	/** Millimetres per hour: 1 drizzle, 5 steady, 15 heavy, 50 storm. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = Weather)
	double Rain = 0.0;

	/** Share of the sky that is covered. Rain brings its own clouds. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = Weather)
	double Cloud = 0.15;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = Weather)
	double Wind = 2.0;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = Weather)
	double Temperature = 23.0;

	/** Puts the weather there at once: a road that has been under this rain for a while. */
	UFUNCTION(BlueprintCallable, Category = Weather)
	void Settle();

	const corniche::WeatherState& Weather() const { return Model.state(); }
	/** Air around the cars, for their simulation. */
	corniche::Environment Air() const;
	/** 0 in full day, 1 when the lamps have to be on. */
	double Night() const { return NightShare; }

	virtual void OnConstruction(const FTransform& Transform) override;
	virtual void BeginPlay() override;
	virtual void Tick(float DeltaSeconds) override;

private:
	corniche::WeatherOrder Order() const;
	void Show();

	UPROPERTY(VisibleAnywhere, Category = Sky)
	TObjectPtr<UDirectionalLightComponent> Sun;

	UPROPERTY(VisibleAnywhere, Category = Sky)
	TObjectPtr<UDirectionalLightComponent> Moon;

	UPROPERTY(VisibleAnywhere, Category = Sky)
	TObjectPtr<USkyAtmosphereComponent> Atmosphere;

	UPROPERTY(VisibleAnywhere, Category = Sky)
	TObjectPtr<USkyLightComponent> SkyLight;

	UPROPERTY(VisibleAnywhere, Category = Sky)
	TObjectPtr<UExponentialHeightFogComponent> Fog;

	UPROPERTY(VisibleAnywhere, Category = Sky)
	TObjectPtr<UPostProcessComponent> Lens;

	/** Numbers that every material reads: rain, wetness, puddles, night. Made by the material pipeline. */
	UPROPERTY(Transient)
	TObjectPtr<UMaterialParameterCollection> Shared;

	corniche::WeatherModel Model;
	double Seconds = 0.0;
	double NightShare = 0.0;
	/** Where the lights were pointed last. The shadows of a whole town are only drawn again when the sun has really moved. */
	corniche::Vec3 SunShown{}, MoonShown{};
};
