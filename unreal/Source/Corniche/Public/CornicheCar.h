// The car the player drives: rigid body, bodywork, voices, cameras and commands around the simulation.
#pragma once

#include "Corniche/Camera.h"
#include "Corniche/Damage.h"
#include "Corniche/Lamps.h"
#include "Corniche/Session.h"
#include "CornicheTypes.h"
#include "CornicheVehicleComponent.h"
#include "GameFramework/Pawn.h"
#include "CornicheCar.generated.h"

class SCornicheDash;
class UInputComponent;
class UPrimitiveComponent;
class UCornicheBodyworkComponent;
class UCornicheChassisComponent;
class UCornicheInput;
class UCornicheRouteAsset;
class UCornicheVoiceComponent;
enum class ECornicheAction : uint8;
struct FHitResult;
struct FMinimalViewInfo;

UCLASS()
class CORNICHE_API ACornicheCar : public APawn
{
	GENERATED_BODY()

public:
	ACornicheCar();

	/** Which car this is. Read once, when the car enters the world. */
	UPROPERTY(EditAnywhere, Category = Car)
	ECornicheModel Model = ECornicheModel::SVJ;

	/** Where the car starts along the road, metres, when the world has a road. */
	UPROPERTY(EditAnywhere, Category = Car)
	double StartDistance = 0.0;

	/** Starts where it has been put, when there is ground, instead of at `StartDistance`. */
	UPROPERTY(EditAnywhere, Category = Car)
	bool bStartHere = false;

	UCornicheVehicleComponent* GetVehicle() const { return Vehicle; }
	UCornicheChassisComponent* GetChassis() const { return Chassis; }
	corniche::CameraView GetView() const { return Cameras.view(); }
	void UseView(corniche::CameraView View) { Cameras.use(View); }
	const corniche::DamageModel& GetDamage() const { return Damage; }

	void SetAutopilot(bool bOn) { Orders.bAutopilot = bOn; }
	bool IsAutopilotOn() const { return Orders.bAutopilot; }
	/** Water on the road, millimetres, and the air around the car. `Night` 0 to 1 and `Rain` in millimetres per hour switch its lamps on. */
	void SetWeather(double Water, const corniche::Environment& Air, double Night, double Rain);
	/** Speed at which the car can still stop behind the one in front, m/s. The autopilot keeps to it. */
	void SetSpeedLimit(double Speed) { Orders.SpeedLimit = Speed; }
	/** Where the car is along the road, from the last picture. False without a road, and as long as the car has just been put somewhere else. */
	bool WhereOnRoad(corniche::Route::Projection& Out) const;
	/** Lamps that the driver asks for, as with the keys. */
	corniche::Lamps& GetLamps() { return Lighting; }
	/** Strength of the last crack in the exhaust since this was asked before, 0 when there was none. */
	double TakeCrack();
	/** Ends of the exhaust pipes, centimetres in the axes of the car. */
	const TArray<FVector>& Exhausts() const;

	/** Drives the car by numbers instead of the player's hands, for the measured runs. Null gives the wheel back. */
	void SetScript(TFunction<void(FCornicheOrders&)> InScript) { Script = MoveTemp(InScript); }

	/** Too deep in the sea to drive out of it. */
	bool IsAtSea() const;
	/** Last good place on the road, metres along it. */
	double LastGoodDistance() const { return Saviour.distance(); }
	/** Engine off, brakes on, deaf to the player: while the world loads. */
	void Hold(bool bOn) { bHeld = bOn; }
	/** How black the picture is, 0 to 1, while the car is brought back to the road. */
	double Darkness() const { return Saviour.shade(); }

	/** Puts the car on the road at a distance along it. False when there is no ground there yet. */
	bool PlaceOnRoad(double Distance, double Speed);
	/** Puts the car on the ground below a point. `Yaw` in degrees. */
	bool PlaceBelow(const FVector& Point, double Yaw, double Speed);

	virtual void BeginPlay() override;
	virtual void Tick(float DeltaSeconds) override;
	virtual void EndPlay(const EEndPlayReason::Type EndPlayReason) override;
	virtual void SetupPlayerInputComponent(UInputComponent* PlayerInputComponent) override;
	virtual void PawnClientRestart() override;
	virtual void CalcCamera(float DeltaTime, FMinimalViewInfo& OutResult) override;

private:
	void ReadHands(float DeltaSeconds);
	void Press(ECornicheAction Which);
	void OnShown(float DeltaSeconds);
	void UpdateLamps(double DeltaSeconds);
	void FollowRoad(double DeltaSeconds);
	/** Repaired, on its wheels: on the road when there is one near, otherwise where it is. */
	void Recover();
	void PlaceVoices(const FVector& Listener, bool bInside);
	bool TryStart();

	UFUNCTION()
	void OnHit(UPrimitiveComponent* HitComponent, AActor* OtherActor, UPrimitiveComponent* OtherComponent, FVector NormalImpulse, const FHitResult& Hit);

	UPROPERTY(VisibleAnywhere, Category = Car)
	TObjectPtr<UCornicheChassisComponent> Chassis;

	UPROPERTY(VisibleAnywhere, Category = Car)
	TObjectPtr<UCornicheVehicleComponent> Vehicle;

	UPROPERTY(VisibleAnywhere, Category = Car)
	TObjectPtr<UCornicheBodyworkComponent> Bodywork;

	/** In the order of corniche::VoicePlace. */
	UPROPERTY(VisibleAnywhere, Category = Car)
	TArray<TObjectPtr<UCornicheVoiceComponent>> Voices;

	UPROPERTY(Transient)
	TObjectPtr<UCornicheInput> Commands;

	/** The road under the car, where there is one: it knows the tunnels. */
	UPROPERTY(Transient)
	TObjectPtr<UCornicheRouteAsset> Road;

	corniche::CameraRig Cameras;
	corniche::CameraInput Look;
	corniche::DamageModel Damage;
	corniche::Lamps Lighting;
	corniche::LampOrder Around;
	FCornicheOrders Orders;
	TFunction<void(FCornicheOrders&)> Script;
	TSharedPtr<SCornicheDash> Dash;
	double Aspect = 16.0 / 9.0;
	/** Cracks that each voice had played when they were last asked for. */
	TArray<uint32> CracksHeard;
	/** Sample of the road nearest to the car at the last picture, -1 to look for it everywhere. */
	int32 RoadSample = -1;
	corniche::Route::Projection OnRoad;
	corniche::Rescue Saviour;
	/** The view that the player had before the car fell into the sea. */
	corniche::CameraView DryView = corniche::CameraView::Count;
	/** When the player last asked to leave: twice in a row ends the game. */
	double AskedToLeave = -10.0;
	bool bHeld = false, bInTunnel = false;
};
