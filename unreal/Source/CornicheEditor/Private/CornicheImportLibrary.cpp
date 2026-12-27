#include "CornicheImportLibrary.h"

#include "AssetCompilingManager.h"
#include "AssetRegistry/AssetRegistryModule.h"
#include "Async/ParallelFor.h"
#include "Chaos/ChaosEngineInterface.h"
#include "Components/InstancedStaticMeshComponent.h"
#include "Components/SceneComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Corniche/Surface.h"
#include "CornicheLampsAsset.h"
#include "CornicheRouteAsset.h"
#include "Editor.h"
#include "Engine/EngineTypes.h"
#include "Engine/StaticMesh.h"
#include "Engine/StaticMeshActor.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "FileHelpers.h"
#include "GameFramework/Actor.h"
#include "Glb.h"
#include "MaterialEditingLibrary.h"
#include "Materials/Material.h"
#include "Materials/MaterialExpression.h"
#include "Materials/MaterialInterface.h"
#include "MeshDescription.h"
#include "MeshTypes.h"
#include "Misc/FileHelper.h"
#include "Misc/PackageName.h"
#include "Misc/Paths.h"
#include "PhysicalMaterials/PhysicalMaterial.h"
#include "PhysicsEngine/BodySetup.h"
#include "SceneTypes.h"
#include "StaticMeshAttributes.h"
#include "UObject/Package.h"
#include "UObject/EnumProperty.h"
#include "UObject/UnrealType.h"
#include "WorldPartition/RuntimeHashSet/RuntimePartition.h"
#include "WorldPartition/RuntimeHashSet/RuntimePartitionLHGrid.h"
#include "WorldPartition/RuntimeHashSet/WorldPartitionRuntimeHashSet.h"
#include "WorldPartition/WorldPartition.h"

DEFINE_LOG_CATEGORY_STATIC(LogCornicheImport, Log, All);

namespace
{
using corniche::glb::Part;
using corniche::glb::Shape;

/** Metres, y up, z to the south, as in glTF; centimetres, z up, y to the south in the engine. The two are mirror images, and so are the ways in which they turn triangles: indices stay as they are. */
FVector ToEngine(const float* P) { return FVector(100.0 * P[0], 100.0 * P[2], 100.0 * P[1]); }

/** The asset of a package, made if there is none. */
template <typename T>
T* Obtain(const FString& Package, bool* bNew = nullptr)
{
	const FString Name = FPackageName::GetShortName(Package);
	T* Asset = FPackageName::DoesPackageExist(Package) ? LoadObject<T>(nullptr, *(Package + TEXT(".") + Name)) : nullptr;
	if (bNew) *bNew = !Asset;
	if (Asset) return Asset;
	Asset = NewObject<T>(CreatePackage(*Package), *Name, RF_Public | RF_Standalone);
	FAssetRegistryModule::AssetCreated(Asset);
	return Asset;
}

bool IsTouchedOnly(const FString& Name) { return Name.StartsWith(TEXT("COL_")); }

struct FMade
{
	const Shape* Source = nullptr;
	FString Package;
	UStaticMesh* Mesh = nullptr;
	FMeshDescription Description;
};

void Describe(const Shape& Source, FMeshDescription& Description)
{
	const int32 Points = static_cast<int32>(Source.points()), Triangles = static_cast<int32>(Source.triangles()), Channels = FMath::Max(1, static_cast<int32>(Source.uvs.size()));
	FStaticMeshAttributes Attributes(Description);
	Attributes.Register();
	Description.SuspendVertexInstanceIndexing();
	Description.SuspendEdgeIndexing();
	Description.SuspendPolygonIndexing();
	Description.SuspendPolygonGroupIndexing();
	Description.SuspendUVIndexing();
	Description.ReserveNewVertices(Points);
	Description.ReserveNewVertexInstances(Points);
	Description.ReserveNewTriangles(Triangles);
	Description.ReserveNewPolygons(Triangles);
	Description.ReserveNewEdges(Points + Triangles);
	Description.ReserveNewPolygonGroups(static_cast<int32>(Source.parts.size()));

	TVertexAttributesRef<FVector3f> Positions = Attributes.GetVertexPositions();
	TVertexInstanceAttributesRef<FVector3f> Normals = Attributes.GetVertexInstanceNormals(), Tangents = Attributes.GetVertexInstanceTangents();
	TVertexInstanceAttributesRef<float> Signs = Attributes.GetVertexInstanceBinormalSigns();
	TVertexInstanceAttributesRef<FVector4f> Colours = Attributes.GetVertexInstanceColors();
	TVertexInstanceAttributesRef<FVector2f> Coordinates = Attributes.GetVertexInstanceUVs();
	Coordinates.SetNumChannels(Channels);

	TArray<FVertexInstanceID> Corners;
	Corners.Reserve(Points);
	for (int32 i = 0; i < Points; ++i)
	{
		const FVertexID Vertex = Description.CreateVertex();
		const FVertexInstanceID Corner = Description.CreateVertexInstance(Vertex);
		Corners.Add(Corner);
		Positions[Vertex] = FVector3f(ToEngine(&Source.positions[3 * i]));
		const float* N = &Source.normals[3 * i];
		const FVector3f Normal(N[0], N[2], N[1]);
		Normals[Corner] = Normal;
		// The build works out real tangents where there are texture coordinates.
		Tangents[Corner] = FVector3f::CrossProduct(FMath::Abs(Normal.Z) < 0.9f ? FVector3f::UpVector : FVector3f::ForwardVector, Normal).GetSafeNormal();
		Signs[Corner] = 1.0f;
		for (int32 Channel = 0; Channel < static_cast<int32>(Source.uvs.size()); ++Channel) Coordinates.Set(Corner, Channel, FVector2f(Source.uvs[Channel][2 * i], Source.uvs[Channel][2 * i + 1]));
		if (!Source.colours.empty())
		{
			// The build turns linear colours into bytes again: this gives the materials the very bytes of the file.
			const uint8* C = &Source.colours[4 * i];
			Colours[Corner] = FVector4f(FLinearColor(FColor(C[0], C[1], C[2], C[3])));
		}
	}

	TPolygonGroupAttributesRef<FName> Slots = Attributes.GetPolygonGroupMaterialSlotNames();
	for (const Part& Piece : Source.parts)
	{
		const FPolygonGroupID Group = Description.CreatePolygonGroup();
		Slots[Group] = FName(UTF8_TO_TCHAR(Piece.material.c_str()));
		for (std::size_t t = 0; t < Piece.indices.size(); t += 3)
		{
			const uint32 A = Piece.indices[t], B = Piece.indices[t + 1], C = Piece.indices[t + 2];
			if (A == B || B == C || C == A) continue;
			const FVertexInstanceID Triangle[3] = {Corners[static_cast<int32>(A)], Corners[static_cast<int32>(B)], Corners[static_cast<int32>(C)]};
			Description.CreateTriangle(Group, Triangle);
		}
	}
	Description.ResumeVertexInstanceIndexing();
	Description.ResumeEdgeIndexing();
	Description.ResumePolygonIndexing();
	Description.ResumePolygonGroupIndexing();
	Description.ResumeUVIndexing();
}

/** The asset of that name, new or as it was, ready to receive its triangles. */
UStaticMesh* Prepare(const FString& PackageName, const Shape& Source, const TMap<FName, UMaterialInterface*>& Materials, const FCornicheMeshOptions& Options)
{
	const FString Name = FPackageName::GetShortName(PackageName);
	const bool bTouched = IsTouchedOnly(Name);
	bool bNew = false;
	UStaticMesh* Mesh = Obtain<UStaticMesh>(PackageName, &bNew);
	if (bNew)
	{
		Mesh->InitResources();
		Mesh->SetLightingGuid(FGuid::NewGuid());
	}
	Mesh->SetNumSourceModels(1);
	FMeshBuildSettings& Build = Mesh->GetSourceModel(0).BuildSettings;
	Build.bRecomputeNormals = false;
	Build.bRecomputeTangents = !Source.uvs.empty() && !bTouched;
	Build.bUseMikkTSpace = false;
	Build.bGenerateLightmapUVs = false;
	Build.bUseFullPrecisionUVs = Options.bPreciseCoordinates;
	Build.bUseHighPrecisionTangentBasis = Options.bFine;
	Build.DistanceFieldResolutionScale = Options.DistanceFieldScale;
	Build.bGenerateDistanceFieldAsIfTwoSided = Options.bLeaves;

	TArray<FStaticMaterial> Slots;
	const UMaterialInterface* const* Whole = Materials.Find(FName(*Name));
	Mesh->GetSectionInfoMap().Clear();
	for (const Part& Piece : Source.parts)
	{
		const FName Slot(UTF8_TO_TCHAR(Piece.material.c_str()));
		const UMaterialInterface* const* Touched = bTouched ? Materials.Find(FName(*(TEXT("COL_") + Slot.ToString()))) : nullptr;
		const UMaterialInterface* const* Found = Whole ? Whole : Touched ? Touched : Materials.Find(Slot);
		if (!Found || !*Found) UE_LOG(LogCornicheImport, Warning, TEXT("%s: no material for %s"), *Name, *Slot.ToString());
		FMeshSectionInfo Section(Slots.Num());
		Section.bEnableCollision = bTouched;
		Section.bCastShadow = !bTouched;
		Mesh->GetSectionInfoMap().Set(0, Slots.Num(), Section);
		Slots.Add(FStaticMaterial(Found && *Found ? const_cast<UMaterialInterface*>(*Found) : UMaterial::GetDefaultMaterial(MD_Surface), Slot, Slot));
	}
	Mesh->GetOriginalSectionInfoMap().CopyFrom(Mesh->GetSectionInfoMap());
	Mesh->SetStaticMaterials(Slots);

	FMeshNaniteSettings Nanite = Mesh->GetNaniteSettings();
	Nanite.bEnabled = Options.bNanite && !bTouched;
	Nanite.ShapePreservation = Options.bPreserveArea ? ENaniteShapePreservation::PreserveArea : ENaniteShapePreservation::None;
	Nanite.FallbackTarget = ENaniteFallbackTarget::PercentTriangles;
	Nanite.FallbackPercentTriangles = Options.FallbackShare;
	// Steps of 1/256 cm and 15 bits; the engine chooses otherwise.
	Nanite.PositionPrecision = Options.bFine ? 8 : MIN_int32;
	Nanite.NormalPrecision = Options.bFine ? 15 : -1;
	Mesh->SetNaniteSettings(Nanite);
	Mesh->bGenerateMeshDistanceField = Options.DistanceFieldScale > 0.0f && !bTouched;
	Mesh->bSupportRayTracing = !bTouched;

	Mesh->CreateBodySetup();
	UBodySetup* Body = Mesh->GetBodySetup();
	Body->Modify();
	Body->CollisionTraceFlag = CTF_UseComplexAsSimple;
	Body->bNeverNeedsCookedCollisionData = !bTouched;
	Body->InvalidatePhysicsData();
	return Mesh;
}

UWorld* OpenWorld()
{
	UWorld* World = GEditor ? GEditor->GetEditorWorldContext().World() : nullptr;
	if (!World) UE_LOG(LogCornicheImport, Error, TEXT("No level is open"));
	return World;
}

/** Takes a component out of everything that computes light. */
void Withdraw(UStaticMeshComponent& Component)
{
	Component.SetCastShadow(false);
	Component.bAffectDistanceFieldLighting = false;
	Component.bAffectDynamicIndirectLighting = false;
	Component.bVisibleInRayTracing = false;
}

/** What only the physics or only the eye needs, in one place for meshes and instances. */
void Settle(UStaticMeshComponent& Component, bool bTouched)
{
	Component.SetMobility(EComponentMobility::Static);
	Component.SetGenerateOverlapEvents(false);
	Component.SetCanEverAffectNavigation(false);
	Component.SetCollisionProfileName(bTouched ? FName(TEXT("BlockAll")) : FName(TEXT("NoCollision")));
	if (!bTouched) return;
	Component.SetVisibility(false);
	Withdraw(Component);
}
} // namespace

TArray<FCornicheMesh> UCornicheImportLibrary::ImportMeshes(const TArray<FString>& Files, const FString& Folder, const TMap<FName, UMaterialInterface*>& Materials, const FCornicheMeshOptions& Options)
{
	// Read and check the files at the same time.
	TArray<TArray64<uint8>> Bytes;
	TArray<std::vector<Shape>> Shapes;
	TArray<FString> Problems;
	Bytes.SetNum(Files.Num());
	Shapes.SetNum(Files.Num());
	Problems.SetNum(Files.Num());
	ParallelFor(Files.Num(), [&](int32 i) {
		if (!FFileHelper::LoadFileToArray(Bytes[i], *Files[i])) Problems[i] = TEXT("cannot be read");
		else Problems[i] = UTF8_TO_TCHAR(corniche::glb::read(std::span<const std::uint8_t>(Bytes[i].GetData(), static_cast<std::size_t>(Bytes[i].Num())), Shapes[i]).c_str());
	});

	TArray<TUniquePtr<FMade>> Made;
	for (int32 i = 0; i < Files.Num(); ++i)
	{
		if (!Problems[i].IsEmpty())
		{
			UE_LOG(LogCornicheImport, Error, TEXT("%s: %s"), *Files[i], *Problems[i]);
			continue;
		}
		for (const Shape& Source : Shapes[i])
		{
			TUniquePtr<FMade>& New = Made.Add_GetRef(MakeUnique<FMade>());
			New->Source = &Source;
			New->Package = Folder / UTF8_TO_TCHAR(Source.name.c_str());
		}
	}
	ParallelFor(Made.Num(), [&](int32 i) { Describe(*Made[i]->Source, Made[i]->Description); });

	TArray<UStaticMesh*> Meshes;
	TArray<UPackage*> Packages;
	TArray<FCornicheMesh> Results;
	for (const TUniquePtr<FMade>& One : Made)
	{
		One->Mesh = Prepare(One->Package, *One->Source, Materials, Options);
		One->Mesh->CreateMeshDescription(0, MoveTemp(One->Description));
		UStaticMesh::FCommitMeshDescriptionParams Commit;
		Commit.bUseHashAsGuid = true; // the same triangles are not built twice
		One->Mesh->CommitMeshDescription(0, Commit);
		Meshes.Add(One->Mesh);
		Packages.Add(One->Mesh->GetPackage());
		FCornicheMesh& Result = Results.AddDefaulted_GetRef();
		Result.Package = One->Package;
		Result.Location = ToEngine(One->Source->place.data());
		Result.Triangles = static_cast<int32>(One->Source->triangles());
	}
	TArray<FText> Errors;
	UStaticMesh::BatchBuild(Meshes, true, nullptr, &Errors);
	FAssetCompilingManager::Get().FinishAllCompilation();
	for (const FText& Error : Errors) UE_LOG(LogCornicheImport, Warning, TEXT("%s"), *Error.ToString());
	for (UPackage* Package : Packages) Package->MarkPackageDirty();
	if (!UEditorLoadingAndSavingUtils::SavePackages(Packages, false)) UE_LOG(LogCornicheImport, Error, TEXT("Some meshes of %s could not be saved"), *Folder);
	return Results;
}

int32 UCornicheImportLibrary::PlaceMeshes(const TArray<FCornicheMesh>& Meshes, FName Folder, bool bAlwaysLoaded, bool bBackdrop)
{
	UWorld* World = OpenWorld();
	int32 Placed = 0;
	for (const FCornicheMesh& One : Meshes)
	{
		const FString Name = FPackageName::GetShortName(One.Package);
		UStaticMesh* Mesh = LoadObject<UStaticMesh>(nullptr, *(One.Package + TEXT(".") + Name));
		AStaticMeshActor* Actor = World && Mesh ? World->SpawnActor<AStaticMeshActor>(One.Location, FRotator::ZeroRotator) : nullptr;
		if (!Actor)
		{
			UE_LOG(LogCornicheImport, Error, TEXT("%s could not be placed"), *One.Package);
			continue;
		}
		UStaticMeshComponent* Component = Actor->GetStaticMeshComponent();
		Component->SetStaticMesh(Mesh);
		Settle(*Component, IsTouchedOnly(Name));
		if (bBackdrop) Withdraw(*Component);
		Actor->SetActorLabel(Name, false);
		Actor->SetFolderPath(Folder);
		Actor->SetIsSpatiallyLoaded(!bAlwaysLoaded);
		++Placed;
	}
	return Placed;
}

int32 UCornicheImportLibrary::PlaceInstances(const TArray<FCornicheScatter>& What, FName Folder, float CellMetres, bool bAlwaysLoaded)
{
	constexpr int32 Width = 14;
	struct FBatch { const FCornicheScatter* Scatter = nullptr; UStaticMesh* Mesh = nullptr; TArray<FTransform> Where; TArray<float> Data; };
	UWorld* World = OpenWorld();
	if (!World || CellMetres <= 0.0f) return 0;

	TMap<FIntPoint, TArray<TUniquePtr<FBatch>>> Cells;
	for (const FCornicheScatter& Scatter : What)
	{
		TArray<uint8> Bytes;
		UStaticMesh* Mesh = LoadObject<UStaticMesh>(nullptr, *(Scatter.Package + TEXT(".") + FPackageName::GetShortName(Scatter.Package)));
		if (!Mesh || !FFileHelper::LoadFileToArray(Bytes, *Scatter.File) || Bytes.Num() % (Width * static_cast<int32>(sizeof(float))) != 0)
		{
			UE_LOG(LogCornicheImport, Error, TEXT("%s of %s could not be placed"), *Scatter.File, *Scatter.Package);
			continue;
		}
		TMap<FIntPoint, FBatch*> Mine;
		const int32 Rows = Bytes.Num() / (Width * static_cast<int32>(sizeof(float)));
		for (int32 Row = 0; Row < Rows; ++Row)
		{
			float V[Width];
			FMemory::Memcpy(V, Bytes.GetData() + Row * sizeof(V), sizeof(V));
			const FIntPoint Cell(FMath::FloorToInt32(V[0] / CellMetres), FMath::FloorToInt32(V[2] / CellMetres));
			FBatch*& Batch = Mine.FindOrAdd(Cell);
			if (!Batch)
			{
				Batch = Cells.FindOrAdd(Cell).Add_GetRef(MakeUnique<FBatch>()).Get();
				Batch->Scatter = &Scatter;
				Batch->Mesh = Mesh;
			}
			// A mirror image turns the other way: the axis of the rotation changes sign besides its exchange of coordinates.
			Batch->Where.Add(FTransform(FQuat(-V[3], -V[5], -V[4], V[6]), ToEngine(V), FVector(V[7], V[9], V[8])));
			Batch->Data.Append(&V[10], 4);
		}
	}

	int32 Placed = 0;
	// Not open to other classes, but it is a property like any other.
	const FEnumProperty* ShadowCache = FindFProperty<FEnumProperty>(UPrimitiveComponent::StaticClass(), TEXT("ShadowCacheInvalidationBehavior"));
	for (const TPair<FIntPoint, TArray<TUniquePtr<FBatch>>>& Cell : Cells)
	{
		// The actor stands among its instances, so that the streaming grid puts it in the right square.
		FBox Bounds(ForceInit);
		for (const TUniquePtr<FBatch>& Batch : Cell.Value)
			for (const FTransform& Where : Batch->Where) Bounds += Where.GetLocation();
		const FVector Centre = Bounds.GetCenter();
		AActor* Actor = World->SpawnActor<AActor>(Centre, FRotator::ZeroRotator);
		if (!Actor) continue;
		USceneComponent* Root = NewObject<USceneComponent>(Actor, TEXT("Root"), RF_Transactional);
		Root->SetMobility(EComponentMobility::Static);
		Actor->SetRootComponent(Root);
		Actor->AddInstanceComponent(Root);
		Root->RegisterComponent();
		Actor->SetActorLocation(Centre);
		for (const TUniquePtr<FBatch>& Batch : Cell.Value)
		{
			UInstancedStaticMeshComponent* Component = NewObject<UInstancedStaticMeshComponent>(Actor, MakeUniqueObjectName(Actor, UInstancedStaticMeshComponent::StaticClass(), *Batch->Mesh->GetName()), RF_Transactional);
			Component->SetStaticMesh(Batch->Mesh);
			const bool bTouched = IsTouchedOnly(Batch->Mesh->GetName());
			Settle(*Component, bTouched);
			if (!bTouched)
			{
				Component->SetCastShadow(Batch->Scatter->bShadow);
				if (Batch->Scatter->Range > 0.0f) Component->SetCullDistances(static_cast<int32>(90.0f * Batch->Scatter->Range), static_cast<int32>(100.0f * Batch->Scatter->Range));
				// Shadows do not follow the wind: they would have to be drawn anew in every picture, for a movement that nobody looks for there.
				Component->SetEvaluateWorldPositionOffset(Batch->Scatter->Sway > 0.0f);
				Component->SetWorldPositionOffsetDisableDistance(FMath::RoundToInt32(100.0f * Batch->Scatter->Sway));
				if (ShadowCache) ShadowCache->GetUnderlyingProperty()->SetIntPropertyValue(ShadowCache->ContainerPtrToValuePtr<void>(Component), static_cast<int64>(EShadowCacheInvalidationBehavior::Rigid));
			}
			Component->SetupAttachment(Root);
			Component->SetNumCustomDataFloats(4);
			Component->PreAllocateInstancesMemory(Batch->Where.Num());
			for (FTransform& Where : Batch->Where) Where.AddToTranslation(-Centre);
			Component->AddInstances(Batch->Where, false, false, false);
			for (int32 i = 0; i < Batch->Where.Num(); ++i) Component->SetCustomData(i, TArrayView<const float>(&Batch->Data[4 * i], 4), false);
			Actor->AddInstanceComponent(Component);
			Component->RegisterComponent();
			Placed += Batch->Where.Num();
		}
		Actor->SetActorLabel(FString::Printf(TEXT("%s_%d_%d"), *FPaths::GetCleanFilename(Folder.ToString()), Cell.Key.X, Cell.Key.Y), false);
		Actor->SetFolderPath(Folder);
		Actor->SetIsSpatiallyLoaded(!bAlwaysLoaded);
	}
	return Placed;
}

int32 UCornicheImportLibrary::ClearFolder(FName Folder)
{
	UWorld* World = OpenWorld();
	TArray<AActor*> Old;
	if (World)
		for (TActorIterator<AActor> It(World); It; ++It)
			if (It->GetFolderPath() == Folder) Old.Add(*It);
	for (AActor* Actor : Old) World->DestroyActor(Actor);
	return Old.Num();
}

UPhysicalMaterial* UCornicheImportLibrary::MakeSurface(const FString& Package, int32 Kind, float Friction, float Rebound)
{
	if (Kind < 0 || Kind >= static_cast<int32>(corniche::SurfaceKind::Count))
	{
		UE_LOG(LogCornicheImport, Error, TEXT("%s: there is no surface %d"), *Package, Kind);
		return nullptr;
	}
	UPhysicalMaterial* Surface = Obtain<UPhysicalMaterial>(Package);
	Surface->SurfaceType = static_cast<EPhysicalSurface>(Kind);
	Surface->Friction = Friction;
	Surface->StaticFriction = Friction;
	Surface->Restitution = Rebound;
	Surface->MarkPackageDirty();
	return UEditorLoadingAndSavingUtils::SavePackages({Surface->GetPackage()}, false) ? Surface : nullptr;
}

bool UCornicheImportLibrary::ConnectCoat(UMaterialExpression* Node, const FString& Strength, const FString& Roughness)
{
	return Node && UMaterialEditingLibrary::ConnectMaterialProperty(Node, Strength, MP_CustomData0) && UMaterialEditingLibrary::ConnectMaterialProperty(Node, Roughness, MP_CustomData1);
}

/** A file that holds nothing but rows of `Stride` numbers. */
static bool ReadRows(const FString& File, int32 Stride, TArray<float>& Out)
{
	TArray<uint8> Bytes;
	const int32 Row = Stride * static_cast<int32>(sizeof(float));
	if (!FFileHelper::LoadFileToArray(Bytes, *File) || Bytes.IsEmpty() || Bytes.Num() % Row != 0)
	{
		UE_LOG(LogCornicheImport, Error, TEXT("%s does not hold rows of %d numbers"), *File, Stride);
		return false;
	}
	Out.SetNumUninitialized(Bytes.Num() / static_cast<int32>(sizeof(float)));
	FMemory::Memcpy(Out.GetData(), Bytes.GetData(), Bytes.Num());
	return true;
}

bool UCornicheImportLibrary::ImportLamps(const FString& File, const FString& Package)
{
	TArray<float> Rows;
	if (!ReadRows(File, corniche::kLampStride, Rows)) return false;
	UCornicheLampsAsset* Lamps = Obtain<UCornicheLampsAsset>(Package);
	Lamps->Rows = MoveTemp(Rows);
	Lamps->MarkPackageDirty();
	return UEditorLoadingAndSavingUtils::SavePackages({Lamps->GetPackage()}, false);
}

bool UCornicheImportLibrary::ImportRoute(const FString& File, const FString& Package)
{
	TArray<float> Samples;
	if (!ReadRows(File, corniche::kRoadStride, Samples)) return false;
	UCornicheRouteAsset* Road = Obtain<UCornicheRouteAsset>(Package);
	Road->Samples = MoveTemp(Samples);
	Road->bClosed = true;
	Road->MarkPackageDirty();
	return UEditorLoadingAndSavingUtils::SavePackages({Road->GetPackage()}, false);
}

bool UCornicheImportLibrary::SetStreaming(float CellMetres, float RangeMetres)
{
	UWorld* World = OpenWorld();
	UWorldPartition* Partition = World ? World->GetWorldPartition() : nullptr;
	UObject* Hash = Partition ? Partition->RuntimeHash.Get() : nullptr;
	// The list of grids is not open to other modules, but it is a property like any other.
	const FArrayProperty* List = Hash ? FindFProperty<FArrayProperty>(Hash->GetClass(), TEXT("RuntimePartitions")) : nullptr;
	if (!List)
	{
		UE_LOG(LogCornicheImport, Error, TEXT("The open level has no World Partition with sets of grids"));
		return false;
	}
	bool bDone = false;
	Hash->Modify();
	for (FRuntimePartitionDesc& Grid : *List->ContainerPtrToValuePtr<TArray<FRuntimePartitionDesc>>(Hash))
	{
		URuntimePartition* Main = Grid.MainLayer;
		const FUInt32Property* Cell = Main ? FindFProperty<FUInt32Property>(Main->GetClass(), TEXT("CellSize")) : nullptr;
		const FIntProperty* Range = Main ? FindFProperty<FIntProperty>(Main->GetClass(), TEXT("LoadingRange")) : nullptr;
		if (!Cell || !Range) continue;
		Main->Modify();
		Cell->SetPropertyValue_InContainer(Main, static_cast<uint32>(100.0f * CellMetres));
		Range->SetPropertyValue_InContainer(Main, static_cast<int32>(100.0f * RangeMetres));
		bDone = true;
	}
	World->MarkPackageDirty();
	return bDone;
}
