#include "CornicheCurtain.h"

#include "Brushes/SlateColorBrush.h"
#include "Engine/World.h"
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
#include "ShaderPipelineCache.h"
#include "Styling/CoreStyle.h"
#include "Styling/WidgetStyle.h"
#include "Types/PaintArgs.h"
#include "Widgets/InvalidateWidgetReason.h"
#include "WorldPartition/WorldPartitionSubsystem.h"

#if WITH_EDITOR
#include "AssetCompilingManager.h"
#include "ShaderCompiler.h"
#endif

FCornicheWork FCornicheWork::Left(const UWorld& World)
{
	int32 Shaders = 0, Assets = 0;
#if WITH_EDITOR
	// Started from the editor's program, as Play.bat does, the game compiles what it meets for the first time.
	if (GShaderCompilingManager) Shaders = GShaderCompilingManager->GetNumRemainingJobs();
	Assets = FAssetCompilingManager::Get().GetNumRemainingAssets();
#endif
	const int32 Pipelines = static_cast<int32>(FShaderPipelineCache::NumPrecompilesRemaining());
	UWorldPartitionSubsystem* Partition = World.GetSubsystem<UWorldPartitionSubsystem>();
	const int32 Places = Partition && !Partition->IsAllStreamingCompleted() ? 1 : 0;
	FCornicheWork Work;
	Work.Number = Shaders + Assets + Pipelines + Places;
	if (Shaders > 0) Work.Words = FString::Printf(TEXT("Préparation des matières : encore %d. La première fois, cela dure plusieurs minutes."), Shaders);
	else if (Assets > 0) Work.Words = FString::Printf(TEXT("Préparation des formes et des images : encore %d."), Assets);
	else if (Pipelines > 0) Work.Words = FString::Printf(TEXT("Préparation de la carte graphique : encore %d."), Pipelines);
	else Work.Words = TEXT("Chargement de la côte.");
	return Work;
}

void SCornicheCurtain::Construct(const FArguments& InArgs)
{
	SetVisibility(EVisibility::HitTestInvisible);
	SetCanTick(false);
	Plain = FSlateColorBrush(FLinearColor::White);
	Since = FPlatformTime::Seconds();
}

void SCornicheCurtain::Show(double Loading, double Black, const FString& Words)
{
	const float Before = Curtain + Dark;
	Curtain = static_cast<float>(Loading);
	Dark = static_cast<float>(Black);
	if (Doing != Words) Doing = Words;
	if (Before > 0.0f || Curtain + Dark > 0.0f) Invalidate(EInvalidateWidgetReason::Paint);
}

int32 SCornicheCurtain::OnPaint(const FPaintArgs& Args, const FGeometry& Geometry, const FSlateRect& Clip, FSlateWindowElementList& Out, int32 Layer, const FWidgetStyle& Style, bool bParentEnabled) const
{
	if (Dark > 0.0f) FSlateDrawElement::MakeBox(Out, Layer, Geometry.ToPaintGeometry(), &Plain, ESlateDrawEffect::None, FLinearColor(0.0f, 0.0f, 0.0f, Dark));
	if (Curtain <= 0.0f) return Layer;
	FSlateDrawElement::MakeBox(Out, Layer + 1, Geometry.ToPaintGeometry(), &Plain, ESlateDrawEffect::None, FLinearColor(0.004f, 0.007f, 0.012f, Curtain));

	const FVector2f Size(Geometry.GetLocalSize());
	const float Unit = Size.Y / 1080.0f;
	const TSharedRef<FSlateFontMeasure> Fonts = FSlateApplication::Get().GetRenderer()->GetFontMeasureService();
	const auto Text = [&](const FString& Words, float X, float Y, const TCHAR* Weight, float Points, const FLinearColor& Colour, float Anchor) {
		const FSlateFontInfo Font = FCoreStyle::GetDefaultFontStyle(Weight, Points * Unit);
		const FVector2f Extent(Fonts->Measure(Words, Font));
		FSlateDrawElement::MakeText(Out, Layer + 2, Geometry.ToPaintGeometry(Extent, FSlateLayoutTransform(FVector2f(X - Anchor * Extent.X, Y))), Words, Font, ESlateDrawEffect::None, FLinearColor(Colour.R, Colour.G, Colour.B, Colour.A * Curtain));
	};
	const FLinearColor White(0.95f, 0.96f, 1.0f, 1.0f), Grey(0.95f, 0.96f, 1.0f, 0.45f);
	const float Middle = 0.5f * Size.X;
	Text(TEXT("CORNICHE DRIVE"), Middle, 210.0f * Unit, TEXT("Bold"), 46.0f, White, 0.5f);
	Text(TEXT("Monaco et la Riviera"), Middle, 296.0f * Unit, TEXT("Regular"), 15.0f, Grey, 0.5f);

	const TCHAR* const Keys[][2] = {{TEXT("Z Q S D ou flèches"), TEXT("conduire")}, {TEXT("Espace"), TEXT("frein à main")}, {TEXT("C"), TEXT("changer de vue")}, {TEXT("V"), TEXT("changer de voiture")}, {TEXT("M"), TEXT("mode de conduite")}, {TEXT("P"), TEXT("conduite automatique")},
		{TEXT("Retour arrière"), TEXT("replacer et réparer la voiture")}, {TEXT("G"), TEXT("qualité de l'image")}, {TEXT("H"), TEXT("images par seconde")}, {TEXT("Échap, deux fois"), TEXT("quitter")}};
	float Y = 400.0f * Unit;
	for (const auto& Key : Keys)
	{
		Text(Key[0], Middle - 18.0f * Unit, Y, TEXT("Bold"), 15.0f, White, 1.0f);
		Text(Key[1], Middle + 18.0f * Unit, Y, TEXT("Regular"), 15.0f, Grey, 0.0f);
		Y += 36.0f * Unit;
	}

	// How long it lasts cannot be known: a light that goes to and fro says that the machine is alive.
	const double Time = FPlatformTime::Seconds() - Since;
	Text(Doing, Middle, 830.0f * Unit, TEXT("Regular"), 15.0f, White, 0.5f);
	const int32 Seconds = static_cast<int32>(Time);
	Text(FString::Printf(TEXT("%d:%02d"), Seconds / 60, Seconds % 60), Middle, 890.0f * Unit, TEXT("Regular"), 12.0f, Grey, 0.5f);
	const float Half = 260.0f * Unit, Short = 50.0f * Unit, At = Middle + (Half - Short) * static_cast<float>(FMath::Sin(1.8 * Time)), Line = 872.0f * Unit;
	const TArray<FVector2f> Rail = {FVector2f(Middle - Half, Line), FVector2f(Middle + Half, Line)}, Light = {FVector2f(At - Short, Line), FVector2f(At + Short, Line)};
	FSlateDrawElement::MakeLines(Out, Layer + 2, Geometry.ToPaintGeometry(), Rail, ESlateDrawEffect::None, FLinearColor(1.0f, 1.0f, 1.0f, 0.12f * Curtain), true, 2.0f * Unit);
	FSlateDrawElement::MakeLines(Out, Layer + 3, Geometry.ToPaintGeometry(), Light, ESlateDrawEffect::None, FLinearColor(1.0f, 0.55f, 0.05f, Curtain), true, 3.0f * Unit);
	return Layer + 3;
}
