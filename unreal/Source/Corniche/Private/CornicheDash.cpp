#include "CornicheDash.h"

#include "CornicheVehicleComponent.h"
#include "Fonts/FontMeasure.h"
#include "Fonts/SlateFontInfo.h"
#include "Framework/Application/SlateApplication.h"
#include "HAL/PlatformTime.h"
#include "Layout/Geometry.h"
#include "Layout/SlateRect.h"
#include "Layout/Visibility.h"
#include "Rendering/DrawElements.h"
#include "Rendering/DrawElementTypes.h"
#include "Rendering/RenderingCommon.h"
#include "Rendering/SlateLayoutTransform.h"
#include "Styling/CoreStyle.h"
#include "Styling/WidgetStyle.h"
#include "Types/PaintArgs.h"
#include "Widgets/InvalidateWidgetReason.h"

namespace
{
constexpr int32 kTimes = 512;
constexpr int32 kArc = 64;
/** The arc of the engine speed, degrees from straight down, clockwise. */
constexpr double kArcStart = 45.0, kArcEnd = 270.0;

FVector2f OnArc(double Share, float Radius)
{
	const double Angle = FMath::DegreesToRadians(kArcStart + (kArcEnd - kArcStart) * Share);
	return FVector2f(static_cast<float>(-Radius * FMath::Sin(Angle)), static_cast<float>(Radius * FMath::Cos(Angle)));
}

const FLinearColor kWhite(0.95f, 0.96f, 1.0f, 1.0f), kDim(0.95f, 0.96f, 1.0f, 0.32f), kRed(1.0f, 0.08f, 0.05f, 1.0f), kAmber(1.0f, 0.55f, 0.05f, 1.0f), kGreen(0.25f, 0.9f, 0.45f, 1.0f), kBlue(0.25f, 0.5f, 1.0f, 1.0f);
} // namespace

void SCornicheDash::Construct(const FArguments& InArgs)
{
	SetVisibility(EVisibility::HitTestInvisible);
	SetCanTick(false);
	Times.SetNumZeroed(kTimes);
}

void SCornicheDash::Say(const FString& Words)
{
	Notice = Words;
	NoticeUntil = FPlatformTime::Seconds() + 3.0;
}

void SCornicheDash::Show(const UCornicheVehicleComponent& Vehicle, const FCornicheOrders& Orders, const corniche::LampState& Lamps)
{
	const corniche::VisualState& Shown = Vehicle.Shown();
	const corniche::Telemetry& Readout = Vehicle.Readout();
	const int32 Before = FMath::RoundToInt32(Speed), GearBefore = Gear;
	Speed = 3.6 * FMath::Abs(Shown.speed);
	Rpm = Shown.engineRpm;
	RedLine = Vehicle.Specification().engine.limiterRpm;
	FullScale = 1000.0 * FMath::CeilToDouble((RedLine + 300.0) / 1000.0);
	Gear = Readout.gear;
	bAbs = Readout.absActive;
	bTraction = Readout.tractionActive;
	bStability = Readout.stabilityActive;
	bStabilityOff = Orders.Stability == corniche::StabilityMode::Off;
	bPilot = Orders.bAutopilot;
	bLeft = Lamps.leftArrow;
	bRight = Lamps.rightArrow;
	bHigh = Lamps.high > 0.5;
	bDipped = Lamps.dipped > 0.5;
	// New texts only when the number changes: the drawing itself runs at every picture.
	if (SpeedText.IsEmpty() || Before != FMath::RoundToInt32(Speed)) SpeedText = FString::FromInt(FMath::RoundToInt32(Speed));
	if (GearText.IsEmpty() || GearBefore != Gear) GearText = Gear < 0 ? FString(TEXT("R")) : (Gear == 0 ? FString(TEXT("N")) : FString::FromInt(Gear));
	const TCHAR* Modes[] = {TEXT("CONFORT"), TEXT("SPORT"), TEXT("PISTE")};
	const TCHAR* Mode = Modes[FMath::Clamp(static_cast<int32>(Orders.Mode), 0, 2)];
	const TCHAR* Box = Orders.bManual ? TEXT("  MANUEL") : TEXT("");
	if (!ModeText.StartsWith(Mode) || ModeText.EndsWith(TEXT("MANUEL")) != Orders.bManual) ModeText = FString(Mode) + Box;

	Times[NextTime] = CornicheMeters::Frame().frameMs;
	NextTime = (NextTime + 1) % kTimes;
	StepCost = Vehicle.StepCost();
	ClockGap = Vehicle.WorstClockGap();
	if (bData && FPlatformTime::Seconds() > NextMeasure) MeasureMachine();
	Invalidate(EInvalidateWidgetReason::Paint);
}

void SCornicheDash::MeasureMachine()
{
	NextMeasure = FPlatformTime::Seconds() + 0.25;
	const corniche::FrameSample Frame = CornicheMeters::Frame();
	const CornicheMeters::FMemory Memory = CornicheMeters::Memory();
	TArray<float> Sorted = Times;
	Sorted.Sort();
	const float Median = Sorted[kTimes / 2], Slow = Sorted[kTimes - 1 - kTimes / 100];
	const double Megabyte = 1024.0 * 1024.0;
	Lines.Reset();
	Lines.Add(FString::Printf(TEXT("%.0f images/s   médiane %.1f ms   p99 %.1f ms"), Median > 0.0f ? 1000.0f / Median : 0.0f, Median, Slow));
	Lines.Add(FString::Printf(TEXT("GPU %.1f   jeu %.1f   rendu %.1f ms"), Frame.gpuMs, Frame.gameMs, Frame.renderMs));
	Lines.Add(FString::Printf(TEXT("résolution %.0f %%"), 100.0 * CornicheMeters::RenderScale()));
	Lines.Add(FString::Printf(TEXT("mémoire vidéo %.0f / %.0f Mo   mémoire %.0f Mo"), Memory.Video / Megabyte, Memory.VideoBudget / Megabyte, Memory.Physical / Megabyte));
	Lines.Add(FString::Printf(TEXT("physique %.0f µs par pas   écart des horloges %.3f cm"), StepCost, ClockGap));
}

int32 SCornicheDash::OnPaint(const FPaintArgs& Args, const FGeometry& Geometry, const FSlateRect& Clip, FSlateWindowElementList& Out, int32 Layer, const FWidgetStyle& Style, bool bParentEnabled) const
{
	const FVector2f Size(Geometry.GetLocalSize());
	const float Unit = Size.Y / 1080.0f;
	const TSharedRef<FSlateFontMeasure> Fonts = FSlateApplication::Get().GetRenderer()->GetFontMeasureService();
	/** `Anchor` 0 = the text starts there, 0.5 = centred, 1 = it ends there. */
	const auto Text = [&](const FString& Words, float X, float Y, const TCHAR* Weight, float Points, const FLinearColor& Colour, float Anchor) {
		const FSlateFontInfo Font = FCoreStyle::GetDefaultFontStyle(Weight, Points * Unit);
		const FVector2f Extent(Fonts->Measure(Words, Font));
		const FVector2f At(X - Anchor * Extent.X, Y);
		FSlateDrawElement::MakeText(Out, Layer + 1, Geometry.ToPaintGeometry(Extent, FSlateLayoutTransform(At + FVector2f(1.5f * Unit, 1.5f * Unit))), Words, Font, ESlateDrawEffect::None, FLinearColor(0.0f, 0.0f, 0.0f, 0.55f * Colour.A));
		FSlateDrawElement::MakeText(Out, Layer + 2, Geometry.ToPaintGeometry(Extent, FSlateLayoutTransform(At)), Words, Font, ESlateDrawEffect::None, Colour);
	};
	const auto Line = [&](const TArray<FVector2f>& Points, const FLinearColor& Colour, float Thickness) {
		if (Points.Num() > 1) FSlateDrawElement::MakeLines(Out, Layer + 1, Geometry.ToPaintGeometry(), Points, ESlateDrawEffect::None, Colour, true, Thickness * Unit);
	};

	// Engine speed around the speed, in the bottom right corner.
	const FVector2f Centre(Size.X - 210.0f * Unit, Size.Y - 200.0f * Unit);
	const float Radius = 142.0f * Unit;
	const double Now = FMath::Clamp(Rpm / FullScale, 0.0, 1.0), Limit = RedLine / FullScale;
	const auto Arc = [&](double From, double To, float R) {
		TArray<FVector2f> Points;
		const int32 Steps = FMath::Max(2, FMath::CeilToInt32(kArc * (To - From)));
		Points.Reserve(Steps + 1);
		for (int32 i = 0; i <= Steps; ++i) Points.Add(Centre + OnArc(From + (To - From) * i / Steps, R));
		return Points;
	};
	Line(Arc(0.0, 1.0, Radius), FLinearColor(0.0f, 0.0f, 0.0f, 0.35f), 9.0f);
	Line(Arc(0.0, 1.0, Radius), kDim, 3.0f);
	Line(Arc(Limit, 1.0, Radius), kRed, 5.0f);
	if (Now > 0.002) Line(Arc(0.0, Now, Radius), Rpm > RedLine - 350.0 ? kRed : kWhite, 6.0f);
	for (int32 i = 0; i <= FMath::RoundToInt32(FullScale / 1000.0); ++i)
	{
		const double Share = 1000.0 * i / FullScale;
		Line({Centre + OnArc(Share, Radius + 4.0f * Unit), Centre + OnArc(Share, Radius + 12.0f * Unit)}, Share >= Limit ? kRed : kDim, 2.0f);
	}
	Text(SpeedText, Centre.X, Centre.Y - 62.0f * Unit, TEXT("Bold"), 54.0f, kWhite, 0.5f);
	Text(TEXT("km/h"), Centre.X, Centre.Y + 24.0f * Unit, TEXT("Regular"), 13.0f, kDim, 0.5f);
	Text(GearText, Centre.X, Centre.Y + 48.0f * Unit, TEXT("Bold"), 34.0f, kAmber, 0.5f);
	Text(ModeText, Centre.X, Centre.Y + 118.0f * Unit, TEXT("Regular"), 13.0f, kWhite, 0.5f);

	// Indicators as arrows on both sides of the speed, headlamps below the red line: green when dipped, blue when high.
	const auto Arrow = [&](float Side) {
		const FVector2f Tip(Centre.X + Side * 100.0f * Unit, Centre.Y - 24.0f * Unit);
		const float Back = Side * 13.0f * Unit, Half = 11.0f * Unit;
		Line({FVector2f(Tip.X - Back, Tip.Y - Half), Tip, FVector2f(Tip.X - Back, Tip.Y + Half)}, kGreen, 5.0f);
	};
	if (bLeft) Arrow(-1.0f);
	if (bRight) Arrow(1.0f);
	if (bDipped || bHigh) Text(bHigh ? TEXT("PLEINS PHARES") : TEXT("FEUX"), Centre.X, Centre.Y - 88.0f * Unit, TEXT("Bold"), 10.0f, bHigh ? kBlue : kGreen, 0.5f);

	// Aids, lit only while they work.
	const float Row = Centre.Y + 148.0f * Unit;
	Text(TEXT("ABS"), Centre.X - 70.0f * Unit, Row, TEXT("Bold"), 11.0f, bAbs ? kAmber : kDim, 0.5f);
	Text(TEXT("TC"), Centre.X, Row, TEXT("Bold"), 11.0f, bTraction ? kAmber : kDim, 0.5f);
	Text(bStabilityOff ? TEXT("ESC OFF") : TEXT("ESC"), Centre.X + 70.0f * Unit, Row, TEXT("Bold"), 11.0f, bStability || bStabilityOff ? kAmber : kDim, 0.5f);
	if (bPilot) Text(TEXT("PILOTE AUTOMATIQUE"), 0.5f * Size.X, Size.Y - 60.0f * Unit, TEXT("Bold"), 14.0f, kGreen, 0.5f);

	const double Left = NoticeUntil - FPlatformTime::Seconds();
	if (Left > 0.0) Text(Notice, 0.5f * Size.X, 0.16f * Size.Y, TEXT("Regular"), 22.0f, FLinearColor(kWhite.R, kWhite.G, kWhite.B, static_cast<float>(FMath::Min(1.0, 2.0 * Left))), 0.5f);

	if (bData)
	{
		float Y = 24.0f * Unit;
		for (const FString& Words : Lines) { Text(Words, 24.0f * Unit, Y, TEXT("Regular"), 12.0f, kWhite, 0.0f); Y += 24.0f * Unit; }
		// The last frames, 20 ms high, with the 60 Hz line: an even band is what matters, not a high average.
		const float Bottom = Y + 90.0f * Unit, Height = 80.0f * Unit, Width = 512.0f * Unit;
		TArray<FVector2f> Trace;
		Trace.Reserve(kTimes);
		for (int32 i = 0; i < kTimes; ++i) Trace.Add(FVector2f(24.0f * Unit + Width * i / kTimes, Bottom - Height * FMath::Min(Times[(NextTime + i) % kTimes] / 20.0f, 1.5f)));
		const float Sixty = Bottom - Height * 16.667f / 20.0f;
		Line({FVector2f(24.0f * Unit, Sixty), FVector2f(24.0f * Unit + Width, Sixty)}, kDim, 1.0f);
		Line(Trace, kGreen, 1.5f);
	}
	return Layer + 2;
}
