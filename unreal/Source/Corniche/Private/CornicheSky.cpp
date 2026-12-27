#include "CornicheSky.h"

#include "Components/DirectionalLightComponent.h"
#include "Components/ExponentialHeightFogComponent.h"
#include "Components/PostProcessComponent.h"
#include "Components/SkyAtmosphereComponent.h"
#include "Components/SkyLightComponent.h"
#include "CornicheTypes.h"
#include "Engine/World.h"
#include "Kismet/KismetMaterialLibrary.h"
#include "Materials/MaterialParameterCollection.h"
#include "Misc/PackageName.h"

ACornicheSky::ACornicheSky()
{
	PrimaryActorTick.bCanEverTick = true;
	PrimaryActorTick.TickGroup = TG_PrePhysics;
#if WITH_EDITORONLY_DATA
	bIsSpatiallyLoaded = false; // the sky is everywhere
#endif

	SetRootComponent(CreateDefaultSubobject<USceneComponent>(TEXT("Root")));

	Sun = CreateDefaultSubobject<UDirectionalLightComponent>(TEXT("Sun"));
	Sun->SetupAttachment(RootComponent);
	Sun->SetMobility(EComponentMobility::Movable);
	Sun->bAtmosphereSunLight = true;
	Sun->AtmosphereSunLightIndex = 0;
	Sun->LightSourceAngle = 0.5357f;
	Sun->bPerPixelAtmosphereTransmittance = true; // the top of the mountain keeps the last light
	Sun->DynamicShadowDistanceMovableLight = 0.0f; // virtual shadow maps cover every distance

	Moon = CreateDefaultSubobject<UDirectionalLightComponent>(TEXT("Moon"));
	Moon->SetupAttachment(RootComponent);
	Moon->SetMobility(EComponentMobility::Movable);
	Moon->bAtmosphereSunLight = true;
	Moon->AtmosphereSunLightIndex = 1;
	Moon->LightSourceAngle = 0.52f;
	Moon->SetLightColor(FLinearColor(0.80f, 0.88f, 1.0f));

	Atmosphere = CreateDefaultSubobject<USkyAtmosphereComponent>(TEXT("Atmosphere"));
	Atmosphere->SetupAttachment(RootComponent);
	Atmosphere->GroundAlbedo = FColor(82, 92, 96); // half sea, half scrub: what lies below the horizon sends back a tenth of the light

	SkyLight = CreateDefaultSubobject<USkyLightComponent>(TEXT("SkyLight"));
	SkyLight->SetupAttachment(RootComponent);
	SkyLight->SetMobility(EComponentMobility::Movable);
	SkyLight->bRealTimeCapture = true;
	SkyLight->SourceType = SLS_CapturedScene;
	SkyLight->bLowerHemisphereIsBlack = false;

	Fog = CreateDefaultSubobject<UExponentialHeightFogComponent>(TEXT("Fog"));
	Fog->SetupAttachment(RootComponent);

	Lens = CreateDefaultSubobject<UPostProcessComponent>(TEXT("Lens"));
	Lens->SetupAttachment(RootComponent);
	Lens->bUnbound = true;
	FPostProcessSettings& Settings = Lens->Settings;
	// The eye of the camera, in real light levels: full sun is about 15, a street with lamps about 3. It does not go lower: a night without lamps is dark, and lit windows keep their colour.
	Settings.bOverride_AutoExposureMethod = true;
	Settings.AutoExposureMethod = AEM_Histogram;
	Settings.bOverride_AutoExposureMinBrightness = true;
	Settings.AutoExposureMinBrightness = 3.0f;
	Settings.bOverride_AutoExposureMaxBrightness = true;
	Settings.AutoExposureMaxBrightness = 15.5f;
	Settings.bOverride_AutoExposureBias = true;
	Settings.bOverride_AutoExposureSpeedUp = true;
	Settings.AutoExposureSpeedUp = 2.6f; // out of a tunnel
	Settings.bOverride_AutoExposureSpeedDown = true;
	Settings.AutoExposureSpeedDown = 1.4f; // into it
	Settings.bOverride_AutoExposureLowPercent = true;
	Settings.AutoExposureLowPercent = 55.0f;
	Settings.bOverride_AutoExposureHighPercent = true;
	Settings.AutoExposureHighPercent = 92.0f;
	Settings.bOverride_BloomIntensity = true;
	Settings.BloomIntensity = 0.35f;
	Settings.bOverride_VignetteIntensity = true;
	Settings.VignetteIntensity = 0.22f;
	Settings.bOverride_SceneFringeIntensity = true;
	Settings.SceneFringeIntensity = 0.0f;
	Settings.bOverride_MotionBlurAmount = true;
	Settings.MotionBlurAmount = 0.30f;
	Settings.bOverride_LumenMaxRoughnessToTraceReflections = true;
	Settings.LumenMaxRoughnessToTraceReflections = 0.35f;
}

corniche::WeatherOrder ACornicheSky::Order() const
{
	corniche::WeatherOrder Wanted;
	Wanted.rain = Rain;
	Wanted.cloud = FMath::Max(Cloud, FMath::Min(1.0, 0.55 + 0.1 * Rain) * (Rain > 0.05 ? 1.0 : 0.0));
	Wanted.wind = Wind;
	Wanted.airTemperature = Temperature;
	Wanted.humidity = Rain > 0.05 ? 0.92 : 0.55;
	return Wanted;
}

corniche::Environment ACornicheSky::Air() const
{
	const corniche::WeatherState& Now = Model.state();
	corniche::Environment Air;
	Air.airTemperature = Now.airTemperature;
	Air.roadTemperature = Now.roadTemperature;
	Air.airDensity = Now.airDensity;
	Air.wind = Now.wind;
	return Air;
}

void ACornicheSky::OnConstruction(const FTransform& Transform)
{
	Super::OnConstruction(Transform);
	Settle();
}

void ACornicheSky::BeginPlay()
{
	Super::BeginPlay();
	const TCHAR* Package = TEXT("/Game/Generated/Materials/MPC_Corniche");
	if (FPackageName::DoesPackageExist(Package)) Shared = LoadObject<UMaterialParameterCollection>(nullptr, TEXT("/Game/Generated/Materials/MPC_Corniche.MPC_Corniche"));
	Settle();
}

void ACornicheSky::Settle()
{
	const double Now = corniche::monacoTime(2026, Month, Day, Hour);
	Model.settle(Order(), corniche::sunAt(Now).elevation);
	SunShown = MoonShown = corniche::Vec3();
	Show();
}

void ACornicheSky::Tick(float DeltaSeconds)
{
	Super::Tick(DeltaSeconds);
	Hour += Pace * DeltaSeconds / 3600.0;
	if (Hour >= 24.0) Hour -= 24.0;
	Model.update(Order(), corniche::sunAt(corniche::monacoTime(2026, Month, Day, Hour)).elevation, DeltaSeconds);
	Seconds += DeltaSeconds;
	Show();
}

void ACornicheSky::Show()
{
	const double Now = corniche::monacoTime(2026, Month, Day, Hour);
	const corniche::SkyBody SunNow = corniche::sunAt(Now), MoonNow = corniche::moonAt(Now);
	const corniche::WeatherState& Air = Model.state();
	NightShare = 1.0 - corniche::smoothStep(-0.10, 0.02, SunNow.elevation);

	// A light shines the way it looks: away from the sun.
	const auto Point = [](UDirectionalLightComponent* Light, const corniche::Vec3& Toward, corniche::Vec3& Last) {
		if (corniche::length(Toward - Last) < 0.0012) return; // a fifteenth of a degree
		Last = Toward;
		Light->SetWorldRotation(CornicheConvert::Direction(-Toward).Rotation());
	};
	Point(Sun, SunNow.direction, SunShown);
	Point(Moon, MoonNow.direction, MoonShown);
	const double Clear = 1.0 - 0.985 * corniche::smoothStep(0.35, 1.0, Air.cloud); // through a covered sky the sun has no edge and no shadow
	const bool bSunUp = SunNow.elevation > -0.12, bMoonUp = MoonNow.elevation > 0.0 && SunNow.elevation < -0.03;
	Sun->SetIntensity(static_cast<float>(corniche::WeatherModel::kSunLux * Clear));
	Moon->SetIntensity(static_cast<float>(corniche::WeatherModel::kMoonLux * FMath::Pow(MoonNow.lit, 1.6) * Clear));
	if (Sun->IsVisible() != bSunUp) Sun->SetVisibility(bSunUp);
	if (Moon->IsVisible() != bMoonUp) Moon->SetVisibility(bMoonUp);

	// Days are bright and nights are dark: left alone, the eye of the camera would even them out.
	Lens->Settings.AutoExposureBias = static_cast<float>(FMath::Lerp(1.4, 0.1, NightShare));

	// Rain hides the other side of the bay. The density of the engine is per ten metres of air.
	Fog->SetFogDensity(static_cast<float>(FMath::Clamp(0.012 * Air.mist + 0.002, 0.002, 0.08)));
	Fog->SetFogHeightFalloff(0.08f);

	if (Shared)
	{
		UWorld* World = GetWorld();
		const auto Tell = [&](const TCHAR* Name, double Value) { UKismetMaterialLibrary::SetScalarParameterValue(World, Shared, Name, static_cast<float>(Value)); };
		Tell(TEXT("Rain"), FMath::Clamp(Air.rain / 25.0, 0.0, 1.0));
		Tell(TEXT("Wetness"), Air.wetness);
		Tell(TEXT("Puddles"), FMath::Clamp(Air.puddle / 9.0, 0.0, 1.0));
		Tell(TEXT("Night"), NightShare);
		Tell(TEXT("Cloud"), Air.cloud);
		UKismetMaterialLibrary::SetVectorParameterValue(World, Shared, TEXT("Wind"), FLinearColor(static_cast<float>(Air.wind.x), static_cast<float>(-Air.wind.y), 0.0f, 0.0f));
	}
}
