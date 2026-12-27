#include "CornicheSky.h"

#include "Components/DirectionalLightComponent.h"
#include "Components/ExponentialHeightFogComponent.h"
#include "Components/PostProcessComponent.h"
#include "Components/SceneComponent.h"
#include "Components/SkyAtmosphereComponent.h"
#include "Components/SkyLightComponent.h"
#include "Components/StaticMeshComponent.h"
#include "CornicheTypes.h"
#include "Engine/Scene.h"
#include "Engine/StaticMesh.h"
#include "Engine/World.h"
#include "Kismet/KismetMaterialLibrary.h"
#include "Materials/MaterialInterface.h"
#include "Materials/MaterialParameterCollection.h"
#include "Misc/PackageName.h"

namespace
{
/** Dust in the purest air, as the engine sets it: scattered and swallowed, 1/km. */
constexpr float kDust = 0.003996f, kSoot = 0.000444f;
/** Clouds throw their shade as far as this, centimetres; beyond, the light is what it is on average. */
constexpr float kShadeReach = 4.0e6f;

template <typename T>
T* Made(const TCHAR* Folder, const TCHAR* Name)
{
	const FString Package = FString::Printf(TEXT("/Game/Generated/%s/%s"), Folder, Name);
	return FPackageName::DoesPackageExist(Package) ? LoadObject<T>(nullptr, *FString::Printf(TEXT("%s.%s"), *Package, Name)) : nullptr;
}
} // namespace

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
	Sun->LightFunctionFadeDistance = kShadeReach;

	Moon = CreateDefaultSubobject<UDirectionalLightComponent>(TEXT("Moon"));
	Moon->SetupAttachment(RootComponent);
	Moon->SetMobility(EComponentMobility::Movable);
	Moon->bAtmosphereSunLight = true;
	Moon->AtmosphereSunLightIndex = 1;
	Moon->LightSourceAngle = 0.52f;
	Moon->SetLightColor(FLinearColor(0.762f, 0.857f, 1.0f));
	Moon->LightFunctionFadeDistance = kShadeReach;

	Atmosphere = CreateDefaultSubobject<USkyAtmosphereComponent>(TEXT("Atmosphere"));
	Atmosphere->SetupAttachment(RootComponent);
	Atmosphere->GroundAlbedo = FColor(82, 92, 96); // half sea, half scrub: what lies below the horizon sends back a tenth of the light

	SkyLight = CreateDefaultSubobject<USkyLightComponent>(TEXT("SkyLight"));
	SkyLight->SetupAttachment(RootComponent);
	SkyLight->SetMobility(EComponentMobility::Movable);
	SkyLight->bRealTimeCapture = true;
	SkyLight->SourceType = SLS_CapturedScene;
	SkyLight->bLowerHemisphereIsBlack = false;
	SkyLight->CubemapResolution = 256; // clouds are to be seen in wet roads and in lacquer

	Fog = CreateDefaultSubobject<UExponentialHeightFogComponent>(TEXT("Fog"));
	Fog->SetupAttachment(RootComponent);

	// Drawn behind everything else, and seen by nothing but the eye and the light of the sky.
	Dome = CreateDefaultSubobject<UStaticMeshComponent>(TEXT("Dome"));
	Dome->SetupAttachment(RootComponent);
	Dome->SetMobility(EComponentMobility::Movable);
	Dome->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	Dome->SetGenerateOverlapEvents(false);
	Dome->SetCanEverAffectNavigation(false);
	Dome->SetCastShadow(false);
	Dome->bAffectDynamicIndirectLighting = false;
	Dome->bAffectDistanceFieldLighting = false;
	Dome->bVisibleInRayTracing = false;
	Dome->bReceivesDecals = false;

	Lens = CreateDefaultSubobject<UPostProcessComponent>(TEXT("Lens"));
	Lens->SetupAttachment(RootComponent);
	Lens->bUnbound = true;
	FPostProcessSettings& Settings = Lens->Settings;
	// The eye of the camera, in real light levels: full sun is about 15, a street with lamps about 2. It does not go lower: a night without lamps is dark, and lit windows keep their colour.
	Settings.bOverride_AutoExposureMethod = true;
	Settings.AutoExposureMethod = AEM_Histogram;
	Settings.bOverride_AutoExposureMinBrightness = true;
	Settings.AutoExposureMinBrightness = 2.0f;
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
	Settings.bOverride_LocalExposureHighlightContrastScale = true;
	Settings.bOverride_LocalExposureShadowContrastScale = true;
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
	Gather();
	Settle();
}

void ACornicheSky::BeginPlay()
{
	Super::BeginPlay();
	Gather();
	Settle();
}

void ACornicheSky::Gather()
{
	Shared = Made<UMaterialParameterCollection>(TEXT("Materials"), TEXT("MPC_Corniche"));
	Shade = Made<UMaterialInterface>(TEXT("Materials"), TEXT("M_Shade"));
	UStaticMesh* Mesh = Made<UStaticMesh>(TEXT("World/Sky"), TEXT("SM_Sky"));
	if (Mesh && Dome->GetStaticMesh() != Mesh) Dome->SetStaticMesh(Mesh);
}

void ACornicheSky::Settle()
{
	Model.settle(Order(), corniche::sunAt(corniche::monacoTime(2026, Month, Day, Hour)).elevation);
	SunShown = MoonShown = corniche::Vec3();
	HazeShown = 0.0;
	ClosedShown = OpenShown = -1.0;
	Show();
}

void ACornicheSky::Tick(float DeltaSeconds)
{
	Super::Tick(DeltaSeconds);
	Hour += Pace * DeltaSeconds / 3600.0;
	if (Hour >= 24.0) Hour -= 24.0;
	Model.update(Order(), corniche::sunAt(corniche::monacoTime(2026, Month, Day, Hour)).elevation, DeltaSeconds);
	Show();
}

void ACornicheSky::Show()
{
	const corniche::WeatherState& Air = Model.state();
	const corniche::SkyState Sky = corniche::skyAt(corniche::monacoTime(2026, Month, Day, Hour), Air);
	NightShare = Sky.night;

	// A light shines the way it looks: away from the sun.
	const auto Point = [](UDirectionalLightComponent* Light, const corniche::Vec3& Toward, corniche::Vec3& Last) {
		if (corniche::length(Toward - Last) < 0.0012) return; // a fifteenth of a degree
		Last = Toward;
		Light->SetWorldRotation(CornicheConvert::Direction(-Toward).Rotation());
	};
	Point(Sun, Sky.sun.direction, SunShown);
	Point(Moon, Sky.moon.direction, MoonShown);

	// The air is lit by all of the sun, also where clouds stand between it and the ground: what they take is for the light function to say.
	Sun->SetIntensity(static_cast<float>(corniche::kSunLux * Sky.strength));
	Moon->SetIntensity(static_cast<float>(1.05 * corniche::kMoonLux * corniche::kNightEye * corniche::moonshine(Sky.moon.lit) * Sky.strength));
	const bool bSunUp = Sky.sun.elevation > -0.20, bMoonUp = Sky.moon.elevation > -0.02 && Sky.sun.elevation < 0.0;
	if (Sun->IsVisible() != bSunUp) Sun->SetVisibility(bSunUp);
	if (Moon->IsVisible() != bMoonUp) Moon->SetVisibility(bMoonUp);
	// One of them at a time draws shadows, and neither under a closed sky.
	const auto Cast = [](UDirectionalLightComponent* Light, bool bWanted) {
		if (static_cast<bool>(Light->CastShadows) != bWanted) Light->SetCastShadows(bWanted);
	};
	const bool bGaps = Sky.cover < 1.3;
	Cast(Sun, bGaps && Sky.sun.elevation > -0.02);
	Cast(Moon, bGaps && Sky.sun.elevation <= -0.02);

	// The light function is a pass over the whole screen: only when there are clouds.
	UMaterialInterface* Wanted = Sky.cover > 0.005 ? Shade.Get() : nullptr;
	for (UDirectionalLightComponent* Light : {Sun.Get(), Moon.Get()})
	{
		if (Light->LightFunctionMaterial != Wanted) Light->SetLightFunctionMaterial(Wanted);
		if (FMath::Abs(Sky.open - OpenShown) > 0.04) Light->SetLightFunctionDisabledBrightness(static_cast<float>(FMath::Clamp((1.0 - Sky.closed) * Sky.open / Sky.strength, 0.0, 1.0)));
	}
	if (FMath::Abs(Sky.open - OpenShown) > 0.04) OpenShown = Sky.open;

	// Haze belongs to the air as long as the sun shines on it. Under a closed sky the fog takes its place, as grey as the clouds.
	if (FMath::Abs(Sky.haze - HazeShown) > 0.02 * HazeShown)
	{
		HazeShown = Sky.haze;
		Atmosphere->SetMieScatteringScale(kDust * static_cast<float>(Sky.haze));
		Atmosphere->SetMieAbsorptionScale(kSoot * static_cast<float>(Sky.haze));
	}
	if (FMath::Abs(Sky.closed - ClosedShown) > 0.01 || FMath::Abs(Sky.air - AirShown) > 0.02)
	{
		ClosedShown = Sky.closed;
		AirShown = Sky.air;
		Atmosphere->SetAerialPespectiveViewDistanceScale(static_cast<float>(Sky.air));
		Atmosphere->SetHeightFogContribution(static_cast<float>(1.0 - Sky.closed));
	}
	// The engine counts in powers of two, per ten metres and per thousandth. The fog thins out up to the base of the clouds.
	Fog->SetFogDensity(static_cast<float>(FMath::Clamp(0.0144 * Sky.fog, 0.0, 0.2)));
	Fog->SetFogHeightFalloff(static_cast<float>(20.8 / Sky.base));
	Fog->SetFogInscatteringColor(FLinearColor(static_cast<float>(Sky.grey.x * Sky.closed), static_cast<float>(Sky.grey.y * Sky.closed), static_cast<float>(Sky.grey.z * Sky.closed)));

	Haze = FVector2D(0.001 * Sky.fog, 1.44 / Sky.base);

	// Days are bright and nights are dark: left alone, the eye of the camera would even them out.
	Lens->Settings.AutoExposureBias = static_cast<float>(FMath::Lerp(1.4, 0.1, NightShare));
	// The eye also sees more than one picture can hold. By night that is most of it: lit windows beside a black hill.
	Lens->Settings.LocalExposureHighlightContrastScale = static_cast<float>(FMath::Lerp(0.85, 0.70, NightShare));
	Lens->Settings.LocalExposureShadowContrastScale = static_cast<float>(FMath::Lerp(0.85, 0.65, NightShare));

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
		corniche::SkyVector Vectors[corniche::kSkyVectors];
		corniche::describe(Sky, Air, Vectors);
		for (const corniche::SkyVector& One : Vectors)
		{
			const FLinearColor Value(static_cast<float>(One.value[0]), static_cast<float>(One.value[1]), static_cast<float>(One.value[2]), static_cast<float>(One.value[3]));
			UKismetMaterialLibrary::SetVectorParameterValue(World, Shared, ANSI_TO_TCHAR(One.name), Value);
		}
	}
}
