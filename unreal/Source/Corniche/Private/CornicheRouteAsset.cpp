#include "CornicheRouteAsset.h"

#include "Misc/PackageName.h"

const TArray<corniche::RoutePoint>& UCornicheRouteAsset::Points() const
{
	const int32 Count = Samples.Num() / corniche::kRoadStride;
	if (Converted.Num() != Count)
	{
		Converted.SetNum(Count);
		Total = Count > 1 ? corniche::convertRoadSamples(Samples.GetData(), Count, bClosed, Converted.GetData()) : 0.0;
	}
	return Converted;
}

double UCornicheRouteAsset::Length() const
{
	Points();
	return Total;
}

corniche::Route UCornicheRouteAsset::Route() const
{
	const TArray<corniche::RoutePoint>& All = Points();
	return corniche::Route(All.GetData(), All.Num(), Total, bClosed);
}

UCornicheRouteAsset* UCornicheRouteAsset::Find()
{
	const TCHAR* Package = TEXT("/Game/Generated/World/Route");
	return FPackageName::DoesPackageExist(Package) ? LoadObject<UCornicheRouteAsset>(nullptr, TEXT("/Game/Generated/World/Route.Route")) : nullptr;
}
