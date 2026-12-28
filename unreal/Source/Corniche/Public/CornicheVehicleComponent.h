// Runs the simulation core inside Unreal's physics thread, 120 times per second whatever the frame rate.
// Chaos owns the rigid body and its collisions. At each step this component reads the body, asks for the ground under the wheels, lets the core work, and gives the force back.
// The two threads never wait for each other: orders go one way and pictures of the car come back through queues.
#pragma once

#include "Components/ActorComponent.h"
#include "Corniche/Driver.h"
#include "Corniche/PoseHistory.h"
#include "Corniche/ProvingGround.h"
#include "CornicheTypes.h"
#include "CornicheVoiceComponent.h"
#include "Engine/EngineBaseTypes.h"
#include "CornicheVehicleComponent.generated.h"

class UCornicheChassisComponent;
class UCornicheRouteAsset;
struct FCornicheSimulation;

/** What the driver and the place ask of the car during one picture. */
struct FCornicheOrders
{
	corniche::RawInput Hands;
	corniche::DriveMode Mode = corniche::DriveMode::Sport;
	corniche::StabilityMode Stability = corniche::StabilityMode::On;
	bool bLaunchControl = false;
	bool bManual = false;
	bool bAutopilot = false;
	/** Off, the engine stands still. Turned on again, the starter wakes it. */
	bool bIgnition = true;
	/** The road test drives. It starts again each time this number changes; zero stops it. */
	uint32 RoadTest = 0;
	/** Added up since the start: a press on a paddle between two steps is never lost, and a picture that repeats the order never doubles it. */
	uint32 ShiftsUp = 0, ShiftsDown = 0;
	/** Changes each time the car is put somewhere else. */
	uint32 Placement = 0;
	double PlacementSpeed = 0.0;
	corniche::Environment Air;
	/** Water on the road, millimetres. */
	double Water = 0.0;
	/** The autopilot never drives faster than that, m/s: there is somebody in front. */
	double SpeedLimit = 1000.0;
};

DECLARE_MULTICAST_DELEGATE_OneParam(FOnCornicheShown, float);

UCLASS(ClassGroup = Corniche)
class CORNICHE_API UCornicheVehicleComponent : public UActorComponent
{
	GENERATED_BODY()

public:
	UCornicheVehicleComponent();

	/** Once, before Place(). The voices are fed by the physics thread. */
	void Configure(ECornicheModel Model, UCornicheChassisComponent* InChassis, const TArray<FCornicheVoice>& Voices);
	/** The road the autopilot follows. Takes a moment: the line of the whole lap is worked out. */
	void SetRoute(const UCornicheRouteAsset* Route, const corniche::AutopilotStyle& Style);
	/** Puts the car on its wheels, at rest or rolling, and starts the simulation. `Yaw` in degrees, `Speed` in m/s. */
	void Place(const FVector& RoadPoint, const FVector& RoadNormal, double Yaw, double Speed);
	bool IsRunning() const { return bRunning; }

	/** Game thread, once per picture, before physics. */
	void Order(const FCornicheOrders& Orders);

	/** The car at the moment shown by this picture. Up to date when `OnShown` fires, after physics. */
	const corniche::VisualState& Shown() const { return State; }
	/** Newest values of the core, for the dashboard. */
	const corniche::Telemetry& Readout() const { return Newest; }
	const corniche::VehicleSpec& Specification() const;
	/** Centre of mass from the point of the road between the axles, centimetres. */
	FVector CentreOfMass() const { return Centre; }

	/** Largest distance seen between the body drawn by Unreal and the body recorded by the core for the same instant, centimetres. Zero when the two clocks agree. */
	double WorstClockGap() const { return ClockGap; }
	/** Microseconds of one physics step, average. */
	double StepCost() const;
	/** Of the road test under way or just finished. */
	const corniche::StraightResult& RoadTest() const { return Test; }
	/** Steps done since the start. */
	int64 Steps() const;

	FOnCornicheShown OnShown;

	virtual void AsyncPhysicsTickComponent(float DeltaTime, float SimTime) override;
	virtual void TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction) override;
	virtual void EndPlay(const EEndPlayReason::Type EndPlayReason) override;

private:
	UPROPERTY(Transient)
	TObjectPtr<UCornicheChassisComponent> Chassis;

	TSharedPtr<FCornicheSimulation, ESPMode::ThreadSafe> Simulation;
	corniche::VisualState State;
	corniche::Telemetry Newest;
	corniche::StraightResult Test;
	FVector Centre = FVector::ZeroVector;
	FCornicheOrders LastOrders;
	double ClockGap = 0.0;
	int32 PicturesSincePlacement = 0;
	bool bRunning = false;
};
