#include "CornicheLampsAsset.h"

#include "Misc/PackageName.h"

const TArray<corniche::StreetLamp>& UCornicheLampsAsset::Lamps() const
{
	const int32 Count = Rows.Num() / corniche::kLampStride;
	if (Converted.Num() != Count)
	{
		Converted.SetNum(Count);
		corniche::convertLamps(Rows.GetData(), Count, Converted.GetData());
	}
	return Converted;
}

UCornicheLampsAsset* UCornicheLampsAsset::Find()
{
	const TCHAR* Package = TEXT("/Game/Generated/World/StreetLamps");
	return FPackageName::DoesPackageExist(Package) ? LoadObject<UCornicheLampsAsset>(nullptr, TEXT("/Game/Generated/World/StreetLamps.StreetLamps")) : nullptr;
}
