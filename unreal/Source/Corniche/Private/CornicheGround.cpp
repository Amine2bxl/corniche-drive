#include "CornicheGround.h"

#include "CollisionShape.h"
#include "Engine/HitResult.h"
#include "Engine/World.h"
#include "GameFramework/Actor.h"
#include "PhysicalMaterials/PhysicalMaterial.h"

namespace
{
/** The order of the physical surfaces in Config/DefaultEngine.ini is that of the core. What has no material is dry asphalt. */
corniche::SurfaceKind SurfaceOf(const UPhysicalMaterial* Material)
{
	const int32 Kind = Material ? static_cast<int32>(Material->SurfaceType.GetValue()) : 0;
	return Kind < static_cast<int32>(corniche::SurfaceKind::Count) ? static_cast<corniche::SurfaceKind>(Kind) : corniche::SurfaceKind::Asphalt;
}
} // namespace

corniche::GroundSample CornicheGround::Under(const UWorld& World, const corniche::Vehicle::Probe& Probe, const FCollisionQueryParams& Query, double Water)
{
	corniche::GroundSample Sample;
	const FVector Start = CornicheConvert::Point(Probe.origin), Way = CornicheConvert::Direction(Probe.direction);
	const double Radius = corniche::frames::kMetresToUnreal * Probe.radius, Length = corniche::frames::kMetresToUnreal * Probe.length;
	FHitResult Hit;
	// A ball rolls over the edge of a kerb and over the joints between triangles, where a ray would see a step.
	bool bHit = World.SweepSingleByChannel(Hit, Start, Start + Way * (Length - Radius), FQuat::Identity, ECC_Vehicle, FCollisionShape::MakeSphere(static_cast<float>(Radius)), Query);
	if (bHit && Hit.bStartPenetrating) bHit = World.LineTraceSingleByChannel(Hit, Start, Start + Way * Length, ECC_Vehicle, Query) && !Hit.bStartPenetrating;
	if (!bHit) return Sample;
	Sample.hit = true;
	Sample.point = CornicheConvert::Point(FVector(Hit.ImpactPoint));
	Sample.normal = CornicheConvert::Direction(FVector(Hit.ImpactNormal));
	Sample.surface = SurfaceOf(Hit.PhysMaterial.Get());
	Sample.waterMm = Water;
	return Sample;
}

bool CornicheGround::Below(const UWorld& World, const FVector& Point, const AActor* Ignored, FHitResult& Hit)
{
	const FCollisionQueryParams Query(SCENE_QUERY_STAT(CornichePlace), false, Ignored);
	return World.LineTraceSingleByChannel(Hit, Point + FVector(0.0, 0.0, 300.0), Point - FVector(0.0, 0.0, 5000.0), ECC_Vehicle, Query);
}
