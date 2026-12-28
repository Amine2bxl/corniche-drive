#include "CornicheChassisComponent.h"

#include "PhysicalMaterials/PhysicalMaterial.h"
#include "PhysicsEngine/BodySetup.h"
#include "PhysicsEngine/BoxElem.h"

UCornicheChassisComponent::UCornicheChassisComponent()
{
	PrimaryComponentTick.bCanEverTick = false;
	Mobility = EComponentMobility::Movable;
	SetCollisionProfileName(TEXT("Vehicle"));
	SetGenerateOverlapEvents(false);
	bHiddenInGame = true;
	CastShadow = false;

	BodyInstance.bSimulatePhysics = false; // the car wakes up once there is a road under it
	BodyInstance.bEnableGravity = false;   // the core adds the weight itself
	BodyInstance.LinearDamping = 0.0f;
	BodyInstance.AngularDamping = 0.0f;
	BodyInstance.bUseCCD = true;           // at 350 km/h a car moves by 80 cm between two physics steps
	BodyInstance.bNotifyRigidBodyCollision = true;
	Extent = FBox(FVector(-250.0, -100.0, 10.0), FVector(250.0, 100.0, 140.0));
}

void UCornicheChassisComponent::SetModel(ECornicheModel Model)
{
	// Length, width and height in centimetres, from the underbody up. The bumpers are narrower than the flanks, like rounded corners.
	const FBox RS6[] = {
		FBox(FVector(-225.0, -97.0, 15.0), FVector(215.0, 97.0, 92.0)),
		FBox(FVector(-249.0, -80.0, 22.0), FVector(249.0, 80.0, 88.0)),
		FBox(FVector(-225.0, -66.0, 92.0), FVector(75.0, 66.0, 143.0)),
	};
	const FBox SVJ[] = {
		FBox(FVector(-222.0, -104.0, 11.0), FVector(205.0, 104.0, 74.0)),
		FBox(FVector(-246.0, -84.0, 14.0), FVector(246.0, 84.0, 60.0)),
		FBox(FVector(-150.0, -62.0, 74.0), FVector(85.0, 62.0, 111.0)),
	};
	// Paint and steel on concrete: a car that touches a wall slides along it.
	SetBoxes(Model == ECornicheModel::SVJ ? TConstArrayView<FBox>(SVJ) : TConstArrayView<FBox>(RS6), 0.35f, true);
}

void UCornicheChassisComponent::SetBoxes(TConstArrayView<FBox> Boxes, float Grip, bool bSlippery)
{
	Shape = NewObject<UBodySetup>(this, NAME_None, RF_Transient);
	Shape->CollisionTraceFlag = CTF_UseSimpleAsComplex;
	Shape->bNeverNeedsCookedCollisionData = true;
	Extent = FBox(ForceInit);
	for (const FBox& Block : Boxes)
	{
		const FVector Size = Block.GetSize();
		FKBoxElem Box(static_cast<float>(Size.X), static_cast<float>(Size.Y), static_cast<float>(Size.Z));
		Box.Center = Block.GetCenter();
		Shape->AggGeom.BoxElems.Add(Box);
		Extent += Block;
	}

	UPhysicalMaterial* Skin = NewObject<UPhysicalMaterial>(this, NAME_None, RF_Transient);
	Skin->Friction = Grip;
	Skin->StaticFriction = Grip;
	Skin->Restitution = 0.12f;
	Skin->bOverrideFrictionCombineMode = bSlippery;
	Skin->FrictionCombineMode = EFrictionCombineMode::Min;
	Shape->PhysMaterial = Skin;

	if (IsRegistered()) RecreatePhysicsState();
	UpdateBounds();
}

FBoxSphereBounds UCornicheChassisComponent::CalcBounds(const FTransform& LocalToWorld) const { return FBoxSphereBounds(Extent).TransformBy(LocalToWorld); }
