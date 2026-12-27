#include "CornicheMeters.h"

#include "DynamicResolutionState.h"
#include "DynamicRHI.h"
#include "Engine/Engine.h"
#include "HAL/IConsoleManager.h"
#include "HAL/PlatformMemory.h"
#include "HAL/PlatformTime.h"
#include "Misc/App.h"
#include "RenderCore.h"
#include "RenderTimer.h"
#include "RHI.h"
#include "RHIGlobals.h"
#include "Templates/RefCounting.h"

#if PLATFORM_WINDOWS
// Windows types stay allowed down to the end of this file: UINT and the constants made with DWORD are only names of the engine otherwise.
#include "Windows/AllowWindowsPlatformTypes.h"
#include <dxgi1_4.h>
#endif

corniche::FrameSample CornicheMeters::Frame()
{
	corniche::FrameSample Sample;
	Sample.frameMs = static_cast<float>(1000.0 * (FApp::GetCurrentTime() - FApp::GetLastTime()));
	Sample.gameMs = FPlatformTime::ToMilliseconds(GGameThreadTime);
	Sample.renderMs = FPlatformTime::ToMilliseconds(GRenderThreadTime);
	Sample.gpuMs = FPlatformTime::ToMilliseconds(RHIGetGPUFrameCycles());
	return Sample;
}

#if PLATFORM_WINDOWS
namespace
{
/** The graphics card Unreal draws with, as Windows sees it. */
TRefCountPtr<IDXGIAdapter3> FindAdapter()
{
	TRefCountPtr<IDXGIAdapter3> Found;
	TRefCountPtr<IDXGIFactory1> Factory;
	if (FAILED(::CreateDXGIFactory1(IID_PPV_ARGS(Factory.GetInitReference())))) return Found;
	TRefCountPtr<IDXGIAdapter1> Adapter;
	for (UINT i = 0; Factory->EnumAdapters1(i, Adapter.GetInitReference()) != DXGI_ERROR_NOT_FOUND; ++i)
	{
		DXGI_ADAPTER_DESC1 About;
		if (SUCCEEDED(Adapter->GetDesc1(&About)) && GRHIAdapterName == About.Description && SUCCEEDED(Adapter->QueryInterface(IID_PPV_ARGS(Found.GetInitReference())))) return Found;
	}
	return Found;
}
} // namespace
#endif

CornicheMeters::FMemory CornicheMeters::Memory()
{
	FMemory Now;
	Now.Physical = FPlatformMemory::GetStats().UsedPhysical;
#if PLATFORM_WINDOWS
	static const TRefCountPtr<IDXGIAdapter3> Adapter = FindAdapter();
	DXGI_QUERY_VIDEO_MEMORY_INFO Info;
	if (Adapter.IsValid() && SUCCEEDED(Adapter->QueryVideoMemoryInfo(0, DXGI_MEMORY_SEGMENT_GROUP_LOCAL, &Info)))
	{
		Now.Video = Info.CurrentUsage;
		Now.VideoBudget = Info.Budget;
	}
#endif
	return Now;
}

double CornicheMeters::ScreenHertz()
{
#if PLATFORM_WINDOWS
	DEVMODEW Mode = {};
	Mode.dmSize = sizeof(Mode);
	if (::EnumDisplaySettingsW(nullptr, ENUM_CURRENT_SETTINGS, &Mode) && Mode.dmDisplayFrequency > 1) return static_cast<double>(Mode.dmDisplayFrequency);
#endif
	return 60.0;
}

double CornicheMeters::RenderScale()
{
	if (GEngine)
	{
		FDynamicResolutionStateInfos Infos;
		GEngine->GetDynamicResolutionCurrentStateInfos(Infos);
		if (Infos.Status == EDynamicResolutionStatus::Enabled || Infos.Status == EDynamicResolutionStatus::DebugForceEnabled) return Infos.ResolutionFractionApproximations[GDynamicPrimaryResolutionFraction];
	}
	static const IConsoleVariable* Percentage = IConsoleManager::Get().FindConsoleVariable(TEXT("r.ScreenPercentage"));
	const float Value = Percentage ? Percentage->GetFloat() : 0.0f;
	return Value > 0.0f ? 0.01 * Value : 1.0;
}

#if PLATFORM_WINDOWS
#include "Windows/HideWindowsPlatformTypes.h"
#endif
