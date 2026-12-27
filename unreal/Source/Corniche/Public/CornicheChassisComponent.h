// The rigid body of a car: a few boxes made from numbers, not from the mesh that is seen, so that the physics never changes with the artwork.
#pragma once

#include "Components/PrimitiveComponent.h"
#include "CornicheTypes.h"
#include "CornicheChassisComponent.generated.h"

class UBodySetup;

UCLASS(ClassGroup = Corniche)
class CORNICHE_API UCornicheChassisComponent : public UPrimitiveComponent
{
	GENERATED_BODY()

public:
	UCornicheChassisComponent();

	/** Before the component is registered. The origin is the point of the road between the axles. */
	void SetModel(ECornicheModel Model);

	virtual UBodySetup* GetBodySetup() override { return Shape; }
	virtual FBoxSphereBounds CalcBounds(const FTransform& LocalToWorld) const override;

private:
	UPROPERTY(Transient, DuplicateTransient)
	TObjectPtr<UBodySetup> Shape;

	FBox Extent;
};
