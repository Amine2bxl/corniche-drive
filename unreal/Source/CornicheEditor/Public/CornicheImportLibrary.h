// What the scripts of Content/Python cannot do themselves, or not fast enough: meshes from the files of the pipelines, placements by the thousand, the streaming grid.
#pragma once

#include "CoreMinimal.h"
#include "Kismet/BlueprintFunctionLibrary.h"
#include "CornicheImportLibrary.generated.h"

class UMaterialExpression;
class UMaterialInterface;
class UPhysicalMaterial;
class UStaticMesh;

USTRUCT(BlueprintType)
struct FCornicheMeshOptions
{
	GENERATED_BODY()

	/** For what is seen. Meshes whose name starts with COL_ are only touched: they get triangles for the physics and nothing else. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = Import)
	bool bNanite = true;

	/** Leaves, needles and bars keep the surface they cover when they become smaller than a pixel. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = Import)
	bool bPreserveArea = false;

	/** Share of the triangles in the simple version of a Nanite mesh, from which hardware rays and distance fields are made. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = Import)
	float FallbackShare = 0.1f;

	/** Finer or coarser distance field for Lumen; 0 for none. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = Import)
	float DistanceFieldScale = 1.0f;

	/** Leaves and blades have no inside: rays of Lumen that meet one from behind have met it all the same. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = Import)
	bool bLeaves = false;

	/** For surfaces whose texture coordinates are metres along a road. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = Import)
	bool bPreciseCoordinates = false;

	/** For lacquer and other mirrors: places and normals precise enough for a reflection to glide over them without steps. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = Import)
	bool bFine = false;
};

/** A mesh that has been made, and where its origin stands in the world. */
USTRUCT(BlueprintType)
struct FCornicheMesh
{
	GENERATED_BODY()

	/** Package name, such as /Game/Generated/World/Road/SM_Road_000. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = Import)
	FString Package;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = Import)
	FVector Location = FVector::ZeroVector;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = Import)
	int32 Triangles = 0;
};

/** A file of placements and the mesh that goes there. */
USTRUCT(BlueprintType)
struct FCornicheScatter
{
	GENERATED_BODY()

	/** Rows of 14 numbers in the axes of glTF: position, rotation (x y z w), scale, colour and a number drawn once for each. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = Import)
	FString File;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = Import)
	FString Package;

	/** Metres from the camera at which it is no longer drawn; 0 for always drawn. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = Import)
	float Range = 0.0f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = Import)
	bool bShadow = true;

	/** Metres from the camera up to which its material moves it, as the wind does with plants; 0 for what stands still. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = Import)
	float Sway = 0.0f;
};

UCLASS()
class CORNICHEEDITOR_API UCornicheImportLibrary : public UBlueprintFunctionLibrary
{
	GENERATED_BODY()

public:
	/**
	 * Makes or remakes one static mesh for each object of some GLB files, builds them together and saves them.
	 * Materials: by slot, by COL_ and the slot for what is only touched, or by the name of a mesh for all the slots of that mesh. What failed is in the log and missing from the result.
	 */
	UFUNCTION(BlueprintCallable, Category = "Corniche|Import")
	static TArray<FCornicheMesh> ImportMeshes(const TArray<FString>& Files, const FString& Folder, const TMap<FName, UMaterialInterface*>& Materials, const FCornicheMeshOptions& Options);

	/** One actor for each mesh in the open level. Those that are only touched are invisible. A backdrop is seen, but throws no shadow and sends no light to other things. Returns how many. */
	UFUNCTION(BlueprintCallable, Category = "Corniche|Import")
	static int32 PlaceMeshes(const TArray<FCornicheMesh>& Meshes, FName Folder, bool bAlwaysLoaded, bool bBackdrop);

	/** One actor for each square of the map, with one instanced component for each mesh in it. Those of a mesh that is only touched are invisible. Returns the number of instances. */
	UFUNCTION(BlueprintCallable, Category = "Corniche|Import")
	static int32 PlaceInstances(const TArray<FCornicheScatter>& What, FName Folder, float CellMetres, bool bAlwaysLoaded);

	/** Removes the actors that an earlier import has put in a folder of the open level. */
	UFUNCTION(BlueprintCallable, Category = "Corniche|Import")
	static int32 ClearFolder(FName Folder);

	/** Physical material of a kind of ground, numbered as in Surface.h. The tyres have their own model: friction and rebound are for the body of the car. */
	UFUNCTION(BlueprintCallable, Category = "Corniche|Import")
	static UPhysicalMaterial* MakeSurface(const FString& Package, int32 Kind, float Friction, float Rebound);

	/** Connects two outputs of a node to the strength and the roughness of the clear coat of its material: the engine does not show these two pins to scripts. */
	UFUNCTION(BlueprintCallable, Category = "Corniche|Import")
	static bool ConnectCoat(UMaterialExpression* Node, const FString& Strength, const FString& Roughness);

	/** The centre line of the road, from Data/route.bin. */
	UFUNCTION(BlueprintCallable, Category = "Corniche|Import")
	static bool ImportRoute(const FString& File, const FString& Package);

	/** The lamps of the streets, from Import/world/lamps/lamps.bin. */
	UFUNCTION(BlueprintCallable, Category = "Corniche|Import")
	static bool ImportLamps(const FString& File, const FString& Package);

	/** Size of the squares of World Partition in the open level, and how far around the player they are loaded. */
	UFUNCTION(BlueprintCallable, Category = "Corniche|Import")
	static bool SetStreaming(float CellMetres, float RangeMetres);
};
