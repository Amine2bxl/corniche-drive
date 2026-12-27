// What the driver reads: speed, gear, engine speed, aids at work. A second page shows how the machine is doing.
#pragma once

#include "Corniche/Lamps.h"
#include "Corniche/PoseHistory.h"
#include "CoreMinimal.h"
#include "CornicheMeters.h"
#include "Widgets/SLeafWidget.h"

class UCornicheVehicleComponent;
struct FCornicheOrders;

class SCornicheDash : public SLeafWidget
{
public:
	SLATE_BEGIN_ARGS(SCornicheDash) {}
	SLATE_END_ARGS()

	void Construct(const FArguments& InArgs);
	/** Once per picture, with the car as it is about to be shown. */
	void Show(const UCornicheVehicleComponent& Vehicle, const FCornicheOrders& Orders, const corniche::LampState& Lamps);
	void ToggleData() { bData = !bData; }
	/** A sentence in the middle of the screen for a few seconds. */
	void Say(const FString& Words);

	virtual int32 OnPaint(const FPaintArgs& Args, const FGeometry& Geometry, const FSlateRect& Clip, FSlateWindowElementList& Out, int32 Layer, const FWidgetStyle& Style, bool bParentEnabled) const override;
	virtual FVector2D ComputeDesiredSize(float LayoutScale) const override { return FVector2D(1.0, 1.0); }

private:
	void MeasureMachine();

	double Speed = 0.0, Rpm = 0.0, RedLine = 8000.0, FullScale = 9000.0;
	int32 Gear = 0;
	bool bAbs = false, bTraction = false, bStability = false, bStabilityOff = false, bPilot = false, bLeft = false, bRight = false, bHigh = false, bDipped = false;
	FString SpeedText, GearText, ModeText, Notice;
	double NoticeUntil = 0.0;

	bool bData = false;
	TArray<FString> Lines;
	double NextMeasure = 0.0;
	/** Frame times of the last seconds, ms, for the worst one per cent and the trace. */
	TArray<float> Times;
	int32 NextTime = 0;
	double StepCost = 0.0, ClockGap = 0.0;
};
