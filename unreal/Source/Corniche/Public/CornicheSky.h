// The light of the day and of the night, the rain and the water on the road. The core says where the sun stands and what the weather does; this actor turns it into lights, air and
// numbers that the materials read. The sky itself, with its clouds and stars, is drawn by one of them on a dome: Shaders/Sky.hlsl.
#pragma once

#include "Corniche/Sky.h"
#include "Corniche/Vehicle.h"
#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "CornicheSky.generated.h"

class UDirectionalLightComponent;
class UExponentialHeightFogComponent;
class UMaterialInterface;
class UMaterialParameterCollection;
class UPostProcessComponent;
class USkyAtmosphereComponent;
class USkyLightComponent;
class UStaticMeshComponent;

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
	/** The mist: share of the light that a metre of it takes at the level of the sea, and how fast it thins out with the height, per metre. */
	FVector2D Mist() const { return Haze; }

	virtual void OnConstruction(const FTransform& Transform) override;
	virtual void BeginPlay() override;
	virtual void Tick(float DeltaSeconds) override;

private:
	corniche::WeatherOrder Order() const { return corniche::usualWeather(Rain, Cloud, Wind, Temperature); }
	/** Finds what the scripts have made: the dome, the shade of the clouds, the numbers of the materials. */
	void Gather();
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
	TObjectPtr<UStaticMeshComponent> Dome;

	UPROPERTY(VisibleAnywhere, Category = Sky)
	TObjectPtr<UPostProcessComponent> Lens;

	/** Numbers that every material reads: rain, wetness, puddles, night, and all that the sky is drawn from. */
	UPROPERTY(Transient)
	TObjectPtr<UMaterialParameterCollection> Shared;

	/** What the low clouds leave of the light of the sun and of the moon. */
	UPROPERTY(Transient)
	TObjectPtr<UMaterialInterface> Shade;

	corniche::WeatherModel Model;
	double NightShare = 0.0;
	FVector2D Haze = FVector2D::ZeroVector;
	/** Where the lights were pointed last. The shadows of a whole town are only drawn again when the sun has really moved. */
	corniche::Vec3 SunShown{}, MoonShown{};
	/** What the air and the light function were told last: each change builds them anew. */
	double HazeShown = 0.0, AirShown = 0.0, ClosedShown = -1.0, OpenShown = -1.0;
};
