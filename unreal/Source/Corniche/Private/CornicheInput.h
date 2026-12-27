// Every command of the driver, made at run time: keys, pad and mouse. The same defaults as the web game, so that nobody learns twice.
#pragma once

#include "CornicheTypes.h"
#include "InputCoreTypes.h"
#include "UObject/Object.h"
#include "CornicheInput.generated.h"

class UEnhancedInputComponent;
class UInputAction;
class UInputMappingContext;

UENUM()
enum class ECornicheAction : uint8
{
	// Read at each picture.
	KeyThrottle, KeyBrake, KeySteer, PadThrottle, PadBrake, PadSteer, Handbrake, StickX, StickY, MouseX, MouseY, Zoom, LookBack,
	// Pressed.
	ShiftUp, ShiftDown, NextView, Reset, NextCar, Mode, Manual, Stability, Autopilot, HighBeam, IndicateLeft, IndicateRight, Hazard, NextProfile, Data, Quit,
	Count UMETA(Hidden)
};

UCLASS(Transient)
class UCornicheInput : public UObject
{
	GENERATED_BODY()

public:
	void Build();
	const UInputAction* Action(ECornicheAction Which) const { return Actions[static_cast<int32>(Which)]; }
	const UInputMappingContext* Mapping() const { return Map; }
	/** Value of a command that is read at each picture. */
	double Value(const UEnhancedInputComponent& Component, ECornicheAction Which) const;
	static bool IsPressed(ECornicheAction Which) { return Which >= ECornicheAction::ShiftUp; }

private:
	void Bind(ECornicheAction Which, const FKey& Key, bool bNegative = false);

	UPROPERTY()
	TArray<TObjectPtr<UInputAction>> Actions;

	UPROPERTY()
	TObjectPtr<UInputMappingContext> Map;
};
