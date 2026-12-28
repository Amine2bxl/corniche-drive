#include "CornicheVehicleComponent.h"

#include "Chaos/ParticleHandle.h"
#include "CornicheChassisComponent.h"
#include "CornicheGround.h"
#include "CornicheRouteAsset.h"
#include "Engine/EngineBaseTypes.h"
#include "Engine/EngineTypes.h"
#include "Engine/World.h"
#include "HAL/PlatformTime.h"
#include "PBDRigidsSolver.h"
#include "Physics/Experimental/PhysScene_Chaos.h"
#include "PhysicsEngine/BodyInstance.h"
#include "PhysicsProxy/SingleParticlePhysicsProxy.h"

#include <atomic>

/** Everything one car needs on the physics thread. */
struct FCornicheSimulation
{
	// Written before the first step, constant afterwards.
	corniche::VehicleSpec Spec;
	FVector Centre = FVector::ZeroVector;
	FCollisionQueryParams Query;
	TArray<FCornicheVoice> Voices;

	// Between the threads.
	corniche::SnapshotQueue<FCornicheOrders, 64> Orders;
	corniche::SnapshotQueue<corniche::Telemetry, 8> Readouts;
	corniche::SnapshotQueue<corniche::StraightResult, 8> Results;
	corniche::PoseHistory Poses;
	std::atomic<double> Cost{0.0};
	std::atomic<int64> Steps{0};

	/** The line of the autopilot. A new one replaces the old one between two steps. */
	struct FLine
	{
		TArray<corniche::RoutePoint> Points;
		TArray<corniche::LinePoint> Line;
		corniche::Route Route;
		corniche::AutopilotStyle Style;
	};
	corniche::SnapshotQueue<TSharedPtr<FLine, ESPMode::ThreadSafe>, 4> Lines;

	// Physics thread only.
	corniche::Vehicle Vehicle;
	corniche::DriverInput Hands;
	corniche::Autopilot Autopilot;
	corniche::StraightRun RoadTest;
	corniche::Controls Controls;
	FCornicheOrders Now;
	TSharedPtr<FLine, ESPMode::ThreadSafe> Line;
	uint32 ShiftsUp = 0, ShiftsDown = 0, Placement = 0, RoadTestNumber = 0;
	bool bDriven = false;
};

namespace
{
auto* SolverOf(const UWorld* World)
{
	FPhysScene* Scene = World ? World->GetPhysicsScene() : nullptr;
	return Scene ? Scene->GetSolver() : nullptr;
}

/** Mass, inertia and centre of mass come from the core, not from the volume of the boxes. Checked at each step: Unreal works them out again whenever the body is rebuilt. */
void ApplyMass(Chaos::FRigidBodyHandle_Internal& Body, const FCornicheSimulation& Sim)
{
	const corniche::VehicleSpec& Spec = Sim.Spec;
	const Chaos::FVec3f Inertia(static_cast<float>(Spec.inertia.x * 1.0e4), static_cast<float>(Spec.inertia.y * 1.0e4), static_cast<float>(Spec.inertia.z * 1.0e4)); // kg cm²
	const bool bRight = FMath::IsNearlyEqual(Body.M(), Spec.mass, 0.01) && FMath::IsNearlyEqual(Body.I()[2], Inertia[2], Inertia[2] * 1.0e-4f) && (FVector(Body.CenterOfMass()) - Sim.Centre).IsNearlyZero(0.001);
	if (bRight) return;
	Body.SetM(Spec.mass);
	Body.SetInvM(1.0 / Spec.mass);
	Body.SetI(Inertia);
	Body.SetInvI(Chaos::FVec3f(1.0f / Inertia[0], 1.0f / Inertia[1], 1.0f / Inertia[2]));
	Body.SetCenterOfMass(Chaos::FVec3(Sim.Centre));
	Body.SetRotationOfMass(Chaos::FRotation3(FQuat::Identity));
	Body.SetLinearEtherDrag(0.0);
	Body.SetAngularEtherDrag(0.0);
	Body.SetGravityEnabled(false);
	Body.SetInertiaConditioningEnabled(false); // it would make the car harder to turn than it is
	Body.SetSleepType(Chaos::ESleepType::NeverSleep);
}
} // namespace

UCornicheVehicleComponent::UCornicheVehicleComponent()
{
	PrimaryComponentTick.bCanEverTick = true;
	PrimaryComponentTick.TickGroup = TG_PostPhysics; // the body has reached the place where this picture shows it
}

const corniche::VehicleSpec& UCornicheVehicleComponent::Specification() const { return Simulation->Spec; }
double UCornicheVehicleComponent::StepCost() const { return Simulation.IsValid() ? Simulation->Cost.load(std::memory_order_relaxed) : 0.0; }
int64 UCornicheVehicleComponent::Steps() const { return Simulation.IsValid() ? Simulation->Steps.load(std::memory_order_relaxed) : 0; }

void UCornicheVehicleComponent::Configure(ECornicheModel Model, UCornicheChassisComponent* InChassis, const TArray<FCornicheVoice>& Voices)
{
	// Once in a life: the physics thread keeps the object. Another car is another actor.
	if (Simulation.IsValid()) return;
	Chassis = InChassis;
	Simulation = MakeShared<FCornicheSimulation, ESPMode::ThreadSafe>();
	Simulation->Spec = Model == ECornicheModel::SVJ ? corniche::makeSVJ() : corniche::makeRS6();
	Simulation->Vehicle.setup(Simulation->Spec);
	Simulation->Voices = Voices;
	Simulation->Query = FCollisionQueryParams(SCENE_QUERY_STAT(CornicheWheel), false, GetOwner());
	Simulation->Query.bReturnPhysicalMaterial = true;
	Centre = Simulation->Centre = CornicheConvert::Point(corniche::centreOfMass(Simulation->Spec));
}

void UCornicheVehicleComponent::SetRoute(const UCornicheRouteAsset* Route, const corniche::AutopilotStyle& Style)
{
	if (!Simulation.IsValid() || !Route || Route->Points().IsEmpty()) return;
	TSharedPtr<FCornicheSimulation::FLine, ESPMode::ThreadSafe> Line = MakeShared<FCornicheSimulation::FLine, ESPMode::ThreadSafe>();
	Line->Points = Route->Points();
	Line->Line.SetNum(Line->Points.Num());
	Line->Route = corniche::Route(Line->Points.GetData(), Line->Points.Num(), Route->Length(), Route->bClosed);
	Line->Style = Style;
	corniche::Autopilot::plan(Line->Route, Style, Line->Line.GetData());
	Simulation->Lines.push(Line);
}

void UCornicheVehicleComponent::Place(const FVector& RoadPoint, const FVector& RoadNormal, double Yaw, double Speed)
{
	if (!Simulation.IsValid() || !Chassis) return;
	// The core says at which height the car rests on its springs. Its own copy is set back by the physics thread, on the next step.
	corniche::Vehicle Copy;
	Copy.setup(Simulation->Spec);
	const corniche::ChassisState Rest = Copy.place(CornicheConvert::Point(RoadPoint), CornicheConvert::Direction(RoadNormal), FMath::DegreesToRadians(-Yaw), Speed);
	const FQuat Rotation = CornicheConvert::Rotation(Rest.rotation);
	const FVector Origin = CornicheConvert::Point(Rest.position) - Rotation.RotateVector(Centre);
	if (!Chassis->IsSimulatingPhysics())
	{
		Chassis->SetWorldLocationAndRotation(Origin, Rotation, false, nullptr, ETeleportType::ResetPhysics);
		Chassis->SetSimulatePhysics(true);
	}
	Chassis->SetWorldLocationAndRotation(Origin, Rotation, false, nullptr, ETeleportType::TeleportPhysics);
	Chassis->SetPhysicsLinearVelocity(CornicheConvert::Point(Rest.velocity));
	Chassis->SetPhysicsAngularVelocityInRadians(FVector::ZeroVector);
	++LastOrders.Placement;
	LastOrders.PlacementSpeed = Speed;
	Simulation->Orders.push(LastOrders);
	PicturesSincePlacement = 0;
	ClockGap = 0.0;
	bRunning = true;
	SetAsyncPhysicsTickEnabled(true);
}

void UCornicheVehicleComponent::Order(const FCornicheOrders& Orders)
{
	if (!Simulation.IsValid()) return;
	const uint32 Placement = LastOrders.Placement;
	const double Speed = LastOrders.PlacementSpeed;
	LastOrders = Orders;
	LastOrders.Placement = Placement;
	LastOrders.PlacementSpeed = Speed;
	Simulation->Orders.push(LastOrders);
}

void UCornicheVehicleComponent::EndPlay(const EEndPlayReason::Type EndPlayReason)
{
	bRunning = false;
	SetAsyncPhysicsTickEnabled(false);
	Super::EndPlay(EndPlayReason);
}

void UCornicheVehicleComponent::AsyncPhysicsTickComponent(float DeltaTime, float SimTime)
{
	Super::AsyncPhysicsTickComponent(DeltaTime, SimTime);
	const UWorld* World = GetWorld();
	const auto* Solver = SolverOf(World);
	if (!Simulation.IsValid() || !Solver || !Chassis || DeltaTime <= 0.0f) return;
	FCornicheSimulation& Sim = *Simulation;
	FBodyInstanceAsyncPhysicsTickHandle Handle = Chassis->GetBodyInstanceAsyncPhysicsTickHandle();
	if (!Handle.IsValid() || !Handle->CanTreatAsRigid()) return;
	const double Start = FPlatformTime::Seconds();
	Chaos::FRigidBodyHandle_Internal& Body = *Handle.operator->();
	ApplyMass(Body, Sim);

	Sim.Orders.drain([&Sim](const FCornicheOrders& Orders) { Sim.Now = Orders; });
	Sim.Lines.drain([&Sim](const TSharedPtr<FCornicheSimulation::FLine, ESPMode::ThreadSafe>& Line) { Sim.Line = Line; Sim.bDriven = false; });
	const FCornicheOrders& Now = Sim.Now;
	if (Now.Placement != Sim.Placement)
	{
		Sim.Placement = Now.Placement;
		Sim.Vehicle.reset(Now.PlacementSpeed);
		Sim.Hands.reset();
		Sim.Controls = corniche::Controls();
		Sim.ShiftsUp = Now.ShiftsUp;
		Sim.ShiftsDown = Now.ShiftsDown;
		Sim.bDriven = false;
	}

	const FVector Origin = Body.X();
	const FQuat Rotation = Body.R();
	corniche::ChassisState Car;
	Car.position = CornicheConvert::Point(Origin + Rotation.RotateVector(Sim.Centre));
	Car.rotation = CornicheConvert::Rotation(Rotation);
	Car.velocity = CornicheConvert::Point(FVector(Body.V()));
	Car.angularVelocity = CornicheConvert::Angular(FVector(Body.W()));

	// The picture of this instant: the body Chaos has now, and the wheels the core left there at the end of the last step.
	const double Time = Solver->GetSolverTime();
	Sim.Poses.push(corniche::PoseHistory::capture(Time, Car, Sim.Vehicle.telemetry(), Sim.Spec));

	corniche::Controls& Controls = Sim.Controls;
	if (Now.RoadTest != 0 && Now.RoadTest != Sim.RoadTestNumber)
	{
		Sim.Vehicle.setTyreTemperature(78.0);
		Sim.RoadTest.begin(Car);
	}
	Sim.RoadTestNumber = Now.RoadTest;
	Controls.mode = Now.Mode;
	Controls.stability = Now.Stability;
	Controls.launchControl = Now.bLaunchControl;
	Controls.ignition = Now.bIgnition;
	if (Now.RoadTest != 0)
	{
		Sim.RoadTest.drive(Car, Sim.Vehicle.telemetry(), DeltaTime, Controls);
		Sim.Results.push(Sim.RoadTest.result());
	}
	else if (Now.bAutopilot && Sim.Line.IsValid())
	{
		if (!Sim.bDriven) { Sim.Autopilot.begin(Sim.Line->Route, Sim.Line->Line.GetData(), Sim.Line->Style); Sim.bDriven = true; }
		Controls.selector = corniche::Selector::Drive;
		Sim.Autopilot.limit(Now.SpeedLimit);
		Sim.Autopilot.drive(Sim.Spec, Car, Sim.Vehicle.telemetry(), DeltaTime, Controls);
	}
	else
	{
		Sim.bDriven = false;
		if (Controls.selector != corniche::Selector::Reverse) Controls.selector = Now.bManual ? corniche::Selector::Manual : corniche::Selector::Drive;
		Sim.Hands.apply(Now.Hands, Sim.Spec, Sim.Vehicle.telemetry(), DeltaTime, Controls);
	}
	Controls.shiftUp = Sim.ShiftsUp != Now.ShiftsUp;
	Controls.shiftDown = Sim.ShiftsDown != Now.ShiftsDown;
	if (Controls.shiftUp) ++Sim.ShiftsUp;
	if (Controls.shiftDown) ++Sim.ShiftsDown;

	std::array<corniche::GroundSample, corniche::kWheels> Ground;
	for (int32 Wheel = 0; Wheel < corniche::kWheels; ++Wheel) Ground[Wheel] = CornicheGround::Under(*World, Sim.Vehicle.wheelProbe(Wheel, Car), Sim.Query, Now.Water);

	const corniche::Vehicle::Wrench Push = Sim.Vehicle.tick(Car, Controls, Ground, Now.Air, DeltaTime);
	if (corniche::isFinite(Push.force) && corniche::isFinite(Push.torque))
	{
		Body.AddForce(Chaos::FVec3(CornicheConvert::Raw(corniche::frames::toUnrealForce(Push.force))));
		Body.AddTorque(Chaos::FVec3(CornicheConvert::Raw(corniche::frames::toUnrealTorque(Push.torque))));
	}

	const double After = Time + DeltaTime;
	const corniche::SoundInput Sound = corniche::SoundInput::capture(After, Sim.Vehicle.telemetry(), Controls, Sim.Spec);
	for (const FCornicheVoice& Voice : Sim.Voices) Voice->push(Sound);
	Sim.Readouts.push(Sim.Vehicle.telemetry());

	const double Cost = 1.0e6 * (FPlatformTime::Seconds() - Start), Average = Sim.Cost.load(std::memory_order_relaxed);
	Sim.Cost.store(Average > 0.0 ? Average + 0.02 * (Cost - Average) : Cost, std::memory_order_relaxed);
	Sim.Steps.fetch_add(1, std::memory_order_relaxed);
}

void UCornicheVehicleComponent::TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction)
{
	Super::TickComponent(DeltaTime, TickType, ThisTickFunction);
	if (!bRunning || !Simulation.IsValid() || !Chassis) return;
	Simulation->Readouts.drain([this](const corniche::Telemetry& Readout) { Newest = Readout; });
	Simulation->Results.drain([this](const corniche::StraightResult& Result) { Test = Result; });
	const auto* Solver = SolverOf(GetWorld());
	if (!Solver) return;
	// Unreal shows the body at this instant, a little in the past, between two steps. The wheels are taken at the same one.
	if (Simulation->Poses.sample(Solver->GetPhysicsResultsTime_External(), State))
	{
		const FVector Recorded = CornicheConvert::Point(State.position), Drawn = Chassis->GetComponentTransform().TransformPosition(Centre);
		if (++PicturesSincePlacement > 30) ClockGap = FMath::Max(ClockGap, FVector::Distance(Recorded, Drawn));
	}
	OnShown.Broadcast(DeltaTime);
}
