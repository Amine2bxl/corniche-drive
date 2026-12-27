#include "CornicheLamps.h"

#include "Camera/CameraTypes.h"
#include "Camera/PlayerCameraManager.h"
#include "Components/PointLightComponent.h"
#include "Components/PostProcessComponent.h"
#include "Components/SceneComponent.h"
#include "Components/SpotLightComponent.h"
#include "Components/StaticMeshComponent.h"
#include "CornicheGame.h"
#include "CornicheLampsAsset.h"
#include "CornicheMeters.h"
#include "CornicheSky.h"
#include "CornicheTypes.h"
#include "Engine/Engine.h"
#include "Engine/GameViewportClient.h"
#include "Engine/Scene.h"
#include "Engine/StaticMesh.h"
#include "Engine/World.h"
#include "GameFramework/PlayerController.h"
#include "HAL/IConsoleManager.h"
#include "Kismet/KismetMaterialLibrary.h"
#include "Materials/MaterialInterface.h"
#include "Materials/MaterialParameterCollection.h"
#include "Misc/PackageName.h"
#include "ProfilingDebugging/CpuProfilerTrace.h"

namespace
{
TAutoConsoleVariable<int32> GLights(TEXT("Corniche.LampLights"), 16, TEXT("How many of the nearest street lamps are lights of the engine, 0 to 48. A pass over the picture gives the light of the others"));
TAutoConsoleVariable<int32> GShadows(TEXT("Corniche.LampShadows"), 6, TEXT("How many of these lights throw shadows"));
TAutoConsoleVariable<float> GReach(TEXT("Corniche.LampReach"), 70.0f, TEXT("Metres from the eye beyond which no street lamp is a light of the engine"));

template <typename T>
T* Made(const TCHAR* Folder, const TCHAR* Name)
{
	const FString Package = FString::Printf(TEXT("/Game/Generated/%s/%s"), Folder, Name);
	return FPackageName::DoesPackageExist(Package) ? LoadObject<T>(nullptr, *FString::Printf(TEXT("%s.%s"), *Package, Name)) : nullptr;
}

template <typename T>
T* Bulb(AActor& Owner)
{
	T* Light = NewObject<T>(&Owner);
	Light->SetupAttachment(Owner.GetRootComponent());
	Light->SetMobility(EComponentMobility::Movable);
	Light->SetIntensityUnits(ELightUnits::Candelas);
	Light->SetSourceRadius(12.0f);
	Light->SetCastShadows(false);
	Light->SetVisibility(false);
	Light->RegisterComponent();
	return Light;
}

float Degrees(double Cosine) { return static_cast<float>(FMath::RadiansToDegrees(FMath::Acos(Cosine))); }
} // namespace

ACornicheLamps::ACornicheLamps()
{
	// After the camera has found its place: the pass and the lights share each lamp by its distance from the eye.
	PrimaryActorTick.bCanEverTick = true;
	PrimaryActorTick.TickGroup = TG_PostUpdateWork;
#if WITH_EDITORONLY_DATA
	bIsSpatiallyLoaded = false;
#endif
	SetRootComponent(CreateDefaultSubobject<USceneComponent>(TEXT("Root")));
	RootComponent->SetMobility(EComponentMobility::Movable);

	Halos = CreateDefaultSubobject<UStaticMeshComponent>(TEXT("Halos"));
	Glitter = CreateDefaultSubobject<UStaticMeshComponent>(TEXT("Glitter"));
	for (UStaticMeshComponent* One : {Halos.Get(), Glitter.Get()})
	{
		One->SetupAttachment(RootComponent);
		One->SetMobility(EComponentMobility::Movable);
		One->SetCollisionEnabled(ECollisionEnabled::NoCollision);
		One->SetGenerateOverlapEvents(false);
		One->SetCanEverAffectNavigation(false);
		One->SetCastShadow(false);
		One->bAffectDynamicIndirectLighting = false;
		One->bAffectDistanceFieldLighting = false;
		One->bVisibleInRayTracing = false;
		One->bReceivesDecals = false;
		One->SetBoundsScale(2.0f); // their material moves the points: columns of light are longer than the harbour
		One->SetVisibility(false);
	}
	Glitter->TranslucencySortPriority = -20; // on the water, below everything that flies

	Pass = CreateDefaultSubobject<UPostProcessComponent>(TEXT("Pass"));
	Pass->SetupAttachment(RootComponent);
	Pass->bUnbound = true;
	Pass->bEnabled = false;
	Pass->Priority = 1.0f;
}

void ACornicheLamps::BeginPlay()
{
	Super::BeginPlay();
	Shared = Made<UMaterialParameterCollection>(TEXT("Materials"), TEXT("MPC_Corniche"));
	Lamps = UCornicheLampsAsset::Find();
	UMaterialInterface* Material = Made<UMaterialInterface>(TEXT("Materials"), TEXT("M_Lamps"));
	UStaticMesh* Points = Made<UStaticMesh>(TEXT("World/Lamps"), TEXT("SM_Lights"));
	UStaticMesh* Columns = Made<UStaticMesh>(TEXT("World/Lamps"), TEXT("SM_Glitter"));
	if (!Shared || !Lamps || !Material || !Points || !Columns)
	{
		UE_LOG(LogCorniche, Warning, TEXT("The lamps of the streets have not been imported: nights are dark. Setup.bat makes them"));
		SetActorTickEnabled(false);
		return;
	}
	Halos->SetStaticMesh(Points);
	Glitter->SetStaticMesh(Columns);
	Pass->AddOrUpdateBlendable(Material, 1.0f);
	Pool = MakeUnique<corniche::LampPool>();
	Pool->setup(Lamps->Lamps().GetData(), Lamps->Lamps().Num());
	Provide(GLights.GetValueOnGameThread());
}

void ACornicheLamps::Provide(int32 Number)
{
	for (int32 i = Beams.Num(); i < FMath::Clamp(Number, 0, corniche::LampPool::kMost); ++i)
	{
		Beams.Add(Bulb<USpotLightComponent>(*this));
		Globes.Add(Bulb<UPointLightComponent>(*this));
		Beams[i]->SetWorldRotation(FRotator(-90.0, 0.0, 0.0)); // every lamp looks down
		Shown.Add(FShown());
	}
}

void ACornicheLamps::Tick(float DeltaSeconds)
{
	Super::Tick(DeltaSeconds);
	TRACE_CPUPROFILER_EVENT_SCOPE(Corniche_Lamps);
	const APlayerController* Player = GetWorld()->GetFirstPlayerController();
	const ACornicheSky* Sky = ACornicheGame::Sky(GetWorld());
	if (!Pool || !Sky || !Player || !Player->PlayerCameraManager) return;
	const FMinimalViewInfo& View = Player->PlayerCameraManager->GetCameraCacheView();

	corniche::LampBudget Budget;
	Budget.lights = GLights.GetValueOnGameThread();
	Budget.shadows = GShadows.GetValueOnGameThread();
	Budget.reach = GReach.GetValueOnGameThread();
	Provide(Budget.lights);
	Pool->setBudget(Budget);
	const double Lit = corniche::smoothStep(0.30, 0.55, Sky->Night()); // as in Halo.hlsl, for a lamp in the middle of all the others
	Pool->update(CornicheConvert::Point(View.Location), Lit);
	for (int32 i = 0; i < Beams.Num(); ++i) Shine(i, Lit);

	const bool bNeeded = Pool->needed();
	if (static_cast<bool>(Pass->bEnabled) != bNeeded) Pass->bEnabled = bNeeded;
	const FVector2D Mist = Sky->Mist();
	UKismetMaterialLibrary::SetVectorParameterValue(GetWorld(), Shared, TEXT("Lamps"), FLinearColor(static_cast<float>(Pool->reach()), static_cast<float>(Lit), static_cast<float>(Mist.X), static_cast<float>(Mist.Y)));
	ShowPoints(View, Lit);
}

void ACornicheLamps::Shine(int32 Index, double Lit)
{
	const corniche::LampPool::Slot& Slot = Pool->slot(Index);
	FShown& Last = Shown[Index];
	if (Slot.lamp < 0)
	{
		if (Last.Lamp >= 0)
		{
			Beams[Index]->SetVisibility(false);
			Globes[Index]->SetVisibility(false);
			Last = FShown();
		}
		return;
	}
	const corniche::StreetLamp& Lamp = Pool->lamp(Slot.lamp);
	USpotLightComponent* Beam = Beams[Index];
	UPointLightComponent* Light = Lamp.cone() ? static_cast<UPointLightComponent*>(Beam) : Globes[Index].Get();
	if (Last.Lamp != Slot.lamp)
	{
		Light->SetWorldLocation(CornicheConvert::Point(Lamp.place));
		Light->SetLightColor(FLinearColor(static_cast<float>(Lamp.colour.x), static_cast<float>(Lamp.colour.y), static_cast<float>(Lamp.colour.z)), false);
		Light->SetAttenuationRadius(static_cast<float>(100.0 * Lamp.reach));
		if (Lamp.cone())
		{
			Beam->SetInnerConeAngle(Degrees(Lamp.inner));
			Beam->SetOuterConeAngle(Degrees(Lamp.outer));
		}
		if (Beam->IsVisible() != Lamp.cone()) Beam->SetVisibility(Lamp.cone());
		if (Globes[Index]->IsVisible() == Lamp.cone()) Globes[Index]->SetVisibility(!Lamp.cone());
		Last.Lamp = Slot.lamp;
		Last.Candelas = -1.0f;
	}
	const float Candelas = static_cast<float>(Lamp.candelas * Slot.weight * (Lamp.always ? 1.0 : Lit));
	if (FMath::Abs(Candelas - Last.Candelas) > 0.002f * static_cast<float>(Lamp.candelas))
	{
		Light->SetIntensity(Candelas);
		Last.Candelas = Candelas;
	}
	if (Lamp.cone() && Slot.shadow != Last.bShadow)
	{
		Beam->SetCastShadows(Slot.shadow);
		Last.bShadow = Slot.shadow;
	}
}

void ACornicheLamps::ShowPoints(const FMinimalViewInfo& View, double Lit)
{
	const bool bLit = Lit > 0.0;
	for (UStaticMeshComponent* One : {Halos.Get(), Glitter.Get()})
	{
		if (One->IsVisible() != bLit) One->SetVisibility(bLit);
	}
	FVector2D Size = FVector2D::ZeroVector;
	if (GEngine && GEngine->GameViewport) GEngine->GameViewport->GetViewportSize(Size);
	if (!bLit || Size.X < 1.0) return;
	// Points of light are a few pixels wide, of the picture as it is drawn before it is made larger.
	const float Pixel = static_cast<float>(2.0 * FMath::Tan(FMath::DegreesToRadians(0.5 * View.FOV)) / (Size.X * FMath::Max(CornicheMeters::RenderScale(), 0.2)));
	if (FMath::Abs(Pixel - PixelShown) > 0.04f * PixelShown)
	{
		Halos->SetCustomPrimitiveDataFloat(0, Pixel);
		PixelShown = Pixel;
	}
}
