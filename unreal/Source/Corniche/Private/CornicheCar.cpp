#include "CornicheCar.h"

#include "Camera/CameraTypes.h"
#include "Components/StaticMeshComponent.h"
#include "CornicheChassisComponent.h"
#include "CornicheDash.h"
#include "CornicheGround.h"
#include "CornicheInput.h"
#include "CornicheRouteAsset.h"
#include "CornicheVoiceComponent.h"
#include "Engine/Engine.h"
#include "Engine/GameViewportClient.h"
#include "Engine/LocalPlayer.h"
#include "Engine/StaticMesh.h"
#include "Engine/World.h"
#include "EnhancedInputComponent.h"
#include "EnhancedInputSubsystems.h"
#include "GameFramework/PlayerController.h"
#include "InputAction.h"
#include "InputMappingContext.h"
#include "UObject/ConstructorHelpers.h"

namespace
{
constexpr int32 kVoices = 5;
/** Radians for one unit of mouse travel. */
constexpr double kMouse = 0.0026;
} // namespace

ACornicheCar::ACornicheCar()
{
	PrimaryActorTick.bCanEverTick = true;
	PrimaryActorTick.TickGroup = TG_PrePhysics;
	AutoPossessAI = EAutoPossessAI::Disabled;

	Chassis = CreateDefaultSubobject<UCornicheChassisComponent>(TEXT("Chassis"));
	SetRootComponent(Chassis);
	Vehicle = CreateDefaultSubobject<UCornicheVehicleComponent>(TEXT("Vehicle"));

	// Plain shapes with the right sizes until the real car has been imported.
	static const ConstructorHelpers::FObjectFinder<UStaticMesh> Cube(TEXT("/Engine/BasicShapes/Cube.Cube")), Cylinder(TEXT("/Engine/BasicShapes/Cylinder.Cylinder"));
	Body = CreateDefaultSubobject<UStaticMeshComponent>(TEXT("Body"));
	Body->SetupAttachment(Chassis);
	Body->SetStaticMesh(Cube.Object);
	Body->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	for (int32 i = 0; i < corniche::kWheels; ++i)
	{
		UStaticMeshComponent* Wheel = CreateDefaultSubobject<UStaticMeshComponent>(*FString::Printf(TEXT("Wheel%d"), i));
		Wheel->SetupAttachment(Chassis);
		Wheel->SetStaticMesh(Cylinder.Object);
		Wheel->SetCollisionEnabled(ECollisionEnabled::NoCollision);
		Wheels.Add(Wheel);
	}
	WheelTurn = FQuat(FVector::XAxisVector, UE_DOUBLE_HALF_PI);

	const TCHAR* Names[kVoices] = {TEXT("Exhaust"), TEXT("EngineBay"), TEXT("FrontAxle"), TEXT("RearAxle"), TEXT("Cabin")};
	for (const TCHAR* Name : Names)
	{
		UCornicheVoiceComponent* Voice = CreateDefaultSubobject<UCornicheVoiceComponent>(Name);
		Voice->SetupAttachment(Chassis);
		Voices.Add(Voice);
	}
}

void ACornicheCar::BeginPlay()
{
	Super::BeginPlay();
	const bool bSVJ = Model == ECornicheModel::SVJ;
	Chassis->SetModel(Model);
	Chassis->OnComponentHit.AddDynamic(this, &ACornicheCar::OnHit);
	Cameras.setup(bSVJ ? corniche::makeSVJCameras() : corniche::makeRS6Cameras());

	TArray<FCornicheVoice> Heard;
	// Behind the exhaust, over the engine, between the wheels of each axle, in the cabin. Centimetres from the point between the axles.
	const FVector Places[kVoices] = {
		{bSVJ ? -230.0 : -245.0, 0.0, bSVJ ? 75.0 : 35.0}, {bSVJ ? -95.0 : 150.0, 0.0, 70.0}, {135.0, 0.0, 20.0}, {-135.0, 0.0, 20.0}, FVector::ZeroVector};
	for (int32 i = 0; i < kVoices; ++i)
	{
		Voices[i]->SetVoice(static_cast<corniche::VoicePlace>(i), Model);
		Voices[i]->SetRelativeLocation(Places[i]);
		Heard.Add(Voices[i]->GetVoice());
	}
	Vehicle->Configure(Model, Chassis, Heard);
	Vehicle->OnShown.AddUObject(this, &ACornicheCar::OnShown);

	const corniche::VehicleSpec& Spec = Vehicle->Specification();
	Body->SetRelativeLocation(FVector(0.0, 0.0, bSVJ ? 55.0 : 72.0));
	Body->SetRelativeScale3D(bSVJ ? FVector(4.9, 2.0, 0.75) : FVector(4.95, 1.9, 1.1));
	for (int32 i = 0; i < corniche::kWheels; ++i)
	{
		const corniche::TyreSpec& Tyre = Spec.axleOf(i).tyre;
		Wheels[i]->SetRelativeScale3D(FVector(2.0 * Tyre.radius, 2.0 * Tyre.radius, Tyre.width));
	}

	TryStart();
}

bool ACornicheCar::TryStart()
{
	const UCornicheRouteAsset* Road = GetWorld()->GetMapName().EndsWith(TEXT("Corniche")) ? UCornicheRouteAsset::Find() : nullptr;
	if (Road ? !PlaceOnRoad(StartDistance, 0.0) : !PlaceBelow(GetActorLocation(), GetActorRotation().Yaw, 0.0)) return false;
	if (Road) Vehicle->SetRoute(Road, corniche::AutopilotStyle());
	for (UCornicheVoiceComponent* Voice : Voices) Voice->Start();
	UE_LOG(LogCorniche, Display, TEXT("Car ready: %hs at %s"), Vehicle->Specification().name, *Chassis->GetComponentLocation().ToCompactString());
	return true;
}

bool ACornicheCar::PlaceOnRoad(double Distance, double Speed)
{
	const UCornicheRouteAsset* Road = UCornicheRouteAsset::Find();
	if (!Road || Road->Points().Num() < 2) return false;
	const corniche::Route Route = Road->Route();
	const corniche::RoutePoint At = Route.at(Distance);
	// On the right-hand lane.
	const FVector Point = CornicheConvert::Point(At.position - At.left * (0.21 * At.width));
	return PlaceBelow(Point, CornicheConvert::Direction(At.tangent).Rotation().Yaw, Speed);
}

bool ACornicheCar::PlaceBelow(const FVector& Point, double Yaw, double Speed)
{
	FHitResult Hit;
	if (!CornicheGround::Below(*GetWorld(), Point, this, Hit))
	{
		// The part of the world around a point only loads once somebody is there.
		if (!Vehicle->IsRunning()) SetActorLocationAndRotation(Point + FVector(0.0, 0.0, 100.0), FRotator(0.0, Yaw, 0.0));
		return false;
	}
	Vehicle->Place(Hit.ImpactPoint, Hit.ImpactNormal, Yaw, Speed);
	Cameras.cut();
	return true;
}

void ACornicheCar::EndPlay(const EEndPlayReason::Type EndPlayReason)
{
	for (UCornicheVoiceComponent* Voice : Voices) Voice->Stop();
	if (Dash.IsValid() && GEngine && GEngine->GameViewport) GEngine->GameViewport->RemoveViewportWidgetContent(Dash.ToSharedRef());
	Dash.Reset();
	Super::EndPlay(EndPlayReason);
}

void ACornicheCar::PawnClientRestart()
{
	Super::PawnClientRestart();
	const APlayerController* Player = Cast<APlayerController>(GetController());
	const ULocalPlayer* Local = Player ? Player->GetLocalPlayer() : nullptr;
	if (UEnhancedInputLocalPlayerSubsystem* Input = ULocalPlayer::GetSubsystem<UEnhancedInputLocalPlayerSubsystem>(Local); Input && Commands)
	{
		Input->ClearAllMappings();
		Input->AddMappingContext(Commands->Mapping(), 0);
	}
	if (!Dash.IsValid() && GEngine && GEngine->GameViewport)
	{
		SAssignNew(Dash, SCornicheDash);
		GEngine->GameViewport->AddViewportWidgetContent(Dash.ToSharedRef());
	}
}

void ACornicheCar::SetupPlayerInputComponent(UInputComponent* PlayerInputComponent)
{
	Super::SetupPlayerInputComponent(PlayerInputComponent);
	Commands = NewObject<UCornicheInput>(this);
	Commands->Build();
	UEnhancedInputComponent* Enhanced = Cast<UEnhancedInputComponent>(PlayerInputComponent);
	if (!Enhanced) { UE_LOG(LogCorniche, Error, TEXT("The project does not use Enhanced Input: the car cannot be driven")); return; }
	for (int32 i = 0; i < static_cast<int32>(ECornicheAction::Count); ++i)
	{
		const ECornicheAction Which = static_cast<ECornicheAction>(i);
		if (UCornicheInput::IsPressed(Which)) Enhanced->BindAction(Commands->Action(Which), ETriggerEvent::Started, this, &ACornicheCar::Press, Which);
		else Enhanced->BindActionValue(Commands->Action(Which));
	}
}

void ACornicheCar::Press(ECornicheAction Which)
{
	switch (Which)
	{
	case ECornicheAction::ShiftUp: ++Orders.ShiftsUp; break;
	case ECornicheAction::ShiftDown: ++Orders.ShiftsDown; break;
	case ECornicheAction::NextView: UseView(static_cast<corniche::CameraView>((static_cast<int32>(GetView()) + 1) % static_cast<int32>(corniche::CameraView::Count))); break;
	case ECornicheAction::Reset:
	{
		// Back on its wheels where it is, on the road when there is one near.
		const UCornicheRouteAsset* Road = UCornicheRouteAsset::Find();
		const corniche::Route Route = Road ? Road->Route() : corniche::Route();
		const FVector Here = Chassis->GetComponentLocation();
		if (Route.valid())
		{
			const corniche::Route::Projection Near = Route.project(CornicheConvert::Point(Here), -1);
			if (FMath::Abs(Near.lateral) < 60.0 && PlaceOnRoad(Near.distance, 0.0)) break;
		}
		PlaceBelow(Here, GetActorRotation().Yaw, 0.0);
		break;
	}
	case ECornicheAction::Mode: Orders.Mode = static_cast<corniche::DriveMode>((static_cast<int32>(Orders.Mode) + 1) % 3); break;
	case ECornicheAction::Manual: Orders.bManual = !Orders.bManual; break;
	case ECornicheAction::Stability: Orders.Stability = static_cast<corniche::StabilityMode>((static_cast<int32>(Orders.Stability) + 1) % 3); break;
	case ECornicheAction::Autopilot: Orders.bAutopilot = !Orders.bAutopilot; break;
	case ECornicheAction::Data: if (Dash.IsValid()) Dash->ToggleData(); break;
	case ECornicheAction::NextCar: if (GEngine) GEngine->Exec(GetWorld(), TEXT("Corniche.Car next")); break;
	case ECornicheAction::NextProfile: if (GEngine) GEngine->Exec(GetWorld(), TEXT("Corniche.Profile next")); break;
	default: break;
	}
}

void ACornicheCar::ReadHands(float DeltaSeconds)
{
	const UEnhancedInputComponent* Input = Cast<UEnhancedInputComponent>(InputComponent);
	if (!Input || !Commands) return;
	const auto Value = [&](ECornicheAction Which) { return Commands->Value(*Input, Which); };
	corniche::RawInput& Hands = Orders.Hands;
	const double KeyThrottle = Value(ECornicheAction::KeyThrottle), KeyBrake = Value(ECornicheAction::KeyBrake), KeySteer = Value(ECornicheAction::KeySteer);
	const double PadThrottle = Value(ECornicheAction::PadThrottle), PadBrake = Value(ECornicheAction::PadBrake), PadSteer = Value(ECornicheAction::PadSteer);
	const bool bKeys = KeyThrottle != 0.0 || KeyBrake != 0.0 || KeySteer != 0.0, bPad = PadThrottle > 0.05 || PadBrake > 0.05 || FMath::Abs(PadSteer) > 0.1;
	// The last one touched decides how the commands are shaped.
	if (bPad) Hands.device = corniche::InputDevice::Pad;
	else if (bKeys) Hands.device = corniche::InputDevice::Keyboard;
	const bool bOnPad = Hands.device == corniche::InputDevice::Pad;
	Hands.throttle = bOnPad ? PadThrottle : KeyThrottle;
	Hands.brake = bOnPad ? PadBrake : KeyBrake;
	Hands.steer = bOnPad ? PadSteer : KeySteer;
	Hands.handbrake = Value(ECornicheAction::Handbrake);

	Look.stickX = Value(ECornicheAction::StickX);
	Look.stickY = Value(ECornicheAction::StickY);
	Look.dragX += kMouse * Value(ECornicheAction::MouseX);
	Look.dragY += kMouse * Value(ECornicheAction::MouseY);
	Look.zoom += Value(ECornicheAction::Zoom);
	Look.lookBack = Value(ECornicheAction::LookBack) != 0.0;
}

void ACornicheCar::Tick(float DeltaSeconds)
{
	Super::Tick(DeltaSeconds);
	if (!Vehicle->IsRunning() && !TryStart()) return;
	ReadHands(DeltaSeconds);
	if (Script)
	{
		FCornicheOrders Scripted = Orders;
		Script(Scripted);
		Vehicle->Order(Scripted);
	}
	else Vehicle->Order(Orders);
}

void ACornicheCar::OnShown(float DeltaSeconds)
{
	const corniche::VisualState& Shown = Vehicle->Shown();
	for (int32 i = 0; i < corniche::kWheels; ++i)
	{
		const corniche::WheelPose Pose = corniche::wheelPose(Vehicle->Specification(), i, Shown.wheels[i]);
		Wheels[i]->SetRelativeLocationAndRotation(CornicheConvert::Point(Pose.position), CornicheConvert::Rotation(Pose.rotation) * WheelTurn);
	}
	if (Dash.IsValid()) Dash->Show(*Vehicle, Orders);
}

void ACornicheCar::CalcCamera(float DeltaTime, FMinimalViewInfo& OutResult)
{
	if (!Vehicle->IsRunning()) { Super::CalcCamera(DeltaTime, OutResult); return; }
	const FTransform& Car = Chassis->GetComponentTransform();
	const corniche::VisualState& Shown = Vehicle->Shown();
	Look.position = CornicheConvert::Point(Car.GetLocation());
	Look.rotation = CornicheConvert::Rotation(Car.GetRotation());
	Look.velocity = Shown.velocity;
	Look.acceleration = Shown.acceleration;
	Look.yawRate = Shown.angularVelocity.z;
	const corniche::CameraPose* Pose = &Cameras.update(Look, DeltaTime);
	Look.dragX = Look.dragY = Look.zoom = 0.0;

	const FVector Pivot = CornicheConvert::Point(Pose->pivot), Wanted = CornicheConvert::Point(Pose->position);
	if (FVector::DistSquared(Pivot, Wanted) > 100.0)
	{
		const FCollisionQueryParams Query(SCENE_QUERY_STAT(CornicheCamera), false, this);
		FHitResult Hit;
		const bool bBlocked = GetWorld()->SweepSingleByChannel(Hit, Pivot, Wanted, FQuat::Identity, ECC_Camera, FCollisionShape::MakeSphere(14.0f), Query);
		Pose = &Cameras.hold((bBlocked ? Hit.Distance : FVector::Distance(Pivot, Wanted)) / corniche::frames::kMetresToUnreal);
	}

	if (GEngine && GEngine->GameViewport)
	{
		FVector2D Size;
		GEngine->GameViewport->GetViewportSize(Size);
		if (Size.X > 0.0 && Size.Y > 0.0) Aspect = Size.X / Size.Y;
	}
	OutResult.Location = CornicheConvert::Point(Pose->position);
	OutResult.Rotation = CornicheConvert::Rotation(Pose->rotation).Rotator();
	OutResult.AspectRatio = static_cast<float>(Aspect);
	OutResult.bConstrainAspectRatio = false;
	OutResult.FOV = static_cast<float>(FMath::RadiansToDegrees(2.0 * FMath::Atan(Aspect * FMath::Tan(FMath::DegreesToRadians(0.5 * Pose->verticalFov)))));
	OutResult.PerspectiveNearClipPlane = Pose->inside ? 3.0f : 10.0f;
	PlaceVoices(OutResult.Location, Pose->inside);
}

void ACornicheCar::PlaceVoices(const FVector& Listener, bool bInside)
{
	for (UCornicheVoiceComponent* Component : Voices)
	{
		const FCornicheVoice& Voice = Component->GetVoice();
		if (!Voice.IsValid()) continue;
		Voice->setVolume(Component->IsInCabin() == bInside ? 1.0f : 0.0f);
		Voice->setListener(static_cast<float>(FVector::Distance(Listener, Component->GetComponentLocation()) / corniche::frames::kMetresToUnreal), 0.0f);
	}
}

void ACornicheCar::OnHit(UPrimitiveComponent* HitComponent, AActor* OtherActor, UPrimitiveComponent* OtherComponent, FVector NormalImpulse, const FHitResult& Hit)
{
	const FTransform& Car = Chassis->GetComponentTransform();
	const double Impulse = NormalImpulse.Size() / corniche::frames::kMetresToUnreal; // N s
	const corniche::Vec3 Point = CornicheConvert::Point(Car.InverseTransformPosition(FVector(Hit.ImpactPoint)));
	const corniche::Vec3 Way = CornicheConvert::Direction(Car.InverseTransformVectorNoScale(NormalImpulse.GetSafeNormal()));
	if (Damage.impact(Point, Way, Impulse, Vehicle->Specification().mass)) UE_LOG(LogCorniche, Display, TEXT("Impact of %.0f N s, damage %.2f"), Impulse, Damage.severity());
}
