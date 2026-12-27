// What hides the picture: the loading screen, with the keys to read meanwhile, and the black moment in which a car comes back to the road.
#pragma once

#include "CoreMinimal.h"
#include "Styling/SlateBrush.h"
#include "Widgets/SLeafWidget.h"

class UWorld;

/** What the engine still has to load or compile for this world. */
struct FCornicheWork
{
	int32 Number = 0;
	/** The part that the player is waiting for, in words. */
	FString Words;

	static FCornicheWork Left(const UWorld& World);
};

class SCornicheCurtain : public SLeafWidget
{
public:
	SLATE_BEGIN_ARGS(SCornicheCurtain) {}
	SLATE_END_ARGS()

	void Construct(const FArguments& InArgs);
	/** Once per picture. `Loading` and `Black` from 0 to 1: how much each of them hides. */
	void Show(double Loading, double Black, const FString& Words);

	virtual int32 OnPaint(const FPaintArgs& Args, const FGeometry& Geometry, const FSlateRect& Clip, FSlateWindowElementList& Out, int32 Layer, const FWidgetStyle& Style, bool bParentEnabled) const override;
	virtual FVector2D ComputeDesiredSize(float LayoutScale) const override { return FVector2D(1.0, 1.0); }

private:
	FSlateBrush Plain;
	FString Doing;
	double Since = 0.0;
	float Curtain = 1.0f, Dark = 0.0f;
};
