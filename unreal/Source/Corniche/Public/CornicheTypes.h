// Types shared by the game module, and the passage between the core (metres, y to the left) and Unreal (centimetres, y to the right).
#pragma once

#include "CoreMinimal.h"
#include "Corniche/Frames.h"
#include "CornicheTypes.generated.h"

CORNICHE_API DECLARE_LOG_CATEGORY_EXTERN(LogCorniche, Log, All);

UENUM(BlueprintType)
enum class ECornicheModel : uint8
{
	RS6 UMETA(DisplayName = "Audi RS6 Avant"),
	SVJ UMETA(DisplayName = "Lamborghini Aventador SVJ")
};

namespace CornicheConvert
{
inline FVector Raw(const corniche::Vec3& V) { return FVector(V.x, V.y, V.z); }
inline corniche::Vec3 Raw(const FVector& V) { return corniche::Vec3(V.X, V.Y, V.Z); }

/** Positions and velocities. */
inline FVector Point(const corniche::Vec3& V) { return Raw(corniche::frames::toUnrealPoint(V)); }
inline corniche::Vec3 Point(const FVector& V) { return corniche::frames::fromUnrealPoint(Raw(V)); }

inline FVector Direction(const corniche::Vec3& V) { return Raw(corniche::frames::mirrorDirection(V)); }
inline corniche::Vec3 Direction(const FVector& V) { return corniche::frames::mirrorDirection(Raw(V)); }

/** Angular velocities, rad/s. */
inline FVector Angular(const corniche::Vec3& V) { return Raw(corniche::frames::mirrorAngular(V)); }
inline corniche::Vec3 Angular(const FVector& V) { return corniche::frames::mirrorAngular(Raw(V)); }

inline FQuat Rotation(const corniche::Quat& Q)
{
	const corniche::Quat M = corniche::frames::mirrorRotation(Q);
	return FQuat(M.x, M.y, M.z, M.w);
}
inline corniche::Quat Rotation(const FQuat& Q) { return corniche::frames::mirrorRotation(corniche::Quat(Q.W, Q.X, Q.Y, Q.Z)); }
} // namespace CornicheConvert
