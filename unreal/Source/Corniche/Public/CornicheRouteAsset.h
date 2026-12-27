// The centre line of the road, written by unreal/Pipeline. The autopilot, the performance run, the tunnels and the map read it.
#pragma once

#include "Corniche/Route.h"
#include "CornicheTypes.h"
#include "Engine/DataAsset.h"
#include "CornicheRouteAsset.generated.h"

UCLASS(BlueprintType)
class CORNICHE_API UCornicheRouteAsset : public UDataAsset
{
	GENERATED_BODY()

public:
	/** Eight values per point: x, y, z, width, cross slope, nothing, tunnel, curvature. Metres, y up, as in assets/world/road.bin of the web game. */
	UPROPERTY()
	TArray<float> Samples;

	UPROPERTY(VisibleAnywhere, Category = Road)
	bool bClosed = true;

	/** In core axes. Worked out from the samples the first time. */
	const TArray<corniche::RoutePoint>& Points() const;
	double Length() const;
	corniche::Route Route() const;

	/** The road of this game, or nothing when the world has not been generated yet. */
	static UCornicheRouteAsset* Find();

private:
	mutable TArray<corniche::RoutePoint> Converted;
	mutable double Total = 0.0;
};
