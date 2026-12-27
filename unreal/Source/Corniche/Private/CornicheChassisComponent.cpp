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
	struct FBlock { FVector Low, High; };
	const FBlock RS6[] = {
		{{-225, -97, 15}, {215, 97, 92}},
		{{-249, -80, 22}, {249, 80, 88}},
		{{-225, -66, 92}, {75, 66, 143}},
	};
	const FBlock SVJ[] = {
		{{-222, -104, 11}, {205, 104, 74}},
		{{-246, -84, 14}, {246, 84, 60}},
		{{-150, -62, 74}, {85, 62, 111}},
	};
	const TConstArrayView<FBlock> Blocks = Model == ECornicheModel::SVJ ? TConstArrayView<FBlock>(SVJ) : TConstArrayView<FBlock>(RS6);

	Shape = NewObject<UBodySetup>(this, NAME_None, RF_Transient);
	Shape->CollisionTraceFlag = CTF_UseSimpleAsComplex;
	Shape->bNeverNeedsCookedCollisionData = true;
	Extent = FBox(ForceInit);
	for (const FBlock& Block : Blocks)
	{
		const FVector Size = Block.High - Block.Low;
		FKBoxElem Box(static_cast<float>(Size.X), static_cast<float>(Size.Y), static_cast<float>(Size.Z));
		Box.Center = 0.5 * (Block.Low + Block.High);
		Shape->AggGeom.BoxElems.Add(Box);
		Extent += FBox(Block.Low, Block.High);
	}

	// Paint and steel on concrete: a car that touches a wall slides along it.
	UPhysicalMaterial* Skin = NewObject<UPhysicalMaterial>(this, NAME_None, RF_Transient);
	Skin->Friction = 0.35f;
	Skin->StaticFriction = 0.35f;
	Skin->Restitution = 0.12f;
	Skin->bOverrideFrictionCombineMode = true;
	Skin->FrictionCombineMode = EFrictionCombineMode::Min;
	Shape->PhysMaterial = Skin;

	if (IsRegistered()) RecreatePhysicsState();
	UpdateBounds();
}

FBoxSphereBounds UCornicheChassisComponent::CalcBounds(const FTransform& LocalToWorld) const { return FBoxSphereBounds(Extent).TransformBy(LocalToWorld); }
