#include "CornicheCarAsset.h"

#include "Misc/PackageName.h"

const FCornicheCarPart* UCornicheCarAsset::Part(FName Role) const
{
	return Parts.FindByPredicate([Role](const FCornicheCarPart& One) { return One.Role == Role && One.Mesh; });
}

UCornicheCarAsset* UCornicheCarAsset::Find(ECornicheModel Model)
{
	const TCHAR* Name = Model == ECornicheModel::SVJ ? TEXT("SVJ") : TEXT("RS6");
	const FString Package = FString::Printf(TEXT("/Game/Generated/Cars/%s"), Name);
	return FPackageName::DoesPackageExist(Package) ? LoadObject<UCornicheCarAsset>(nullptr, *(Package + TEXT(".") + Name)) : nullptr;
}
