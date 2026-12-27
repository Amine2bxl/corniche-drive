// What lies under a wheel, or under a car that is about to be put on the road.
#pragma once

#include "CollisionQueryParams.h"
#include "Corniche/Vehicle.h"
#include "CornicheTypes.h"

class AActor;
class UWorld;
struct FHitResult;

namespace CornicheGround
{
/** Physics thread, four times per step. */
corniche::GroundSample Under(const UWorld& World, const corniche::Vehicle::Probe& Probe, const FCollisionQueryParams& Query, double Water);
/** Game thread: nearest ground below a point, or a little above it. */
bool Below(const UWorld& World, const FVector& Point, const AActor* Ignored, FHitResult& Hit);
} // namespace CornicheGround
