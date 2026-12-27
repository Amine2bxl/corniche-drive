// Where every lamp of the streets stands and how strong it is, written by unreal/Pipeline/corniche_world/lamps.py.
#pragma once

#include "Corniche/LampPool.h"
#include "CornicheTypes.h"
#include "Engine/DataAsset.h"
#include "CornicheLampsAsset.generated.h"

UCLASS(BlueprintType)
class CORNICHE_API UCornicheLampsAsset : public UDataAsset
{
	GENERATED_BODY()

public:
	/** Rows of lamps.bin. */
	UPROPERTY()
	TArray<float> Rows;

	/** In core axes. Worked out from the rows the first time. */
	const TArray<corniche::StreetLamp>& Lamps() const;

	/** Those of this world, or nothing when it has not been generated yet. */
	static UCornicheLampsAsset* Find();

private:
	mutable TArray<corniche::StreetLamp> Converted;
};
