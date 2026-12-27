#include "CornicheInput.h"

#include "EnhancedActionKeyMapping.h"
#include "EnhancedInputComponent.h"
#include "InputAction.h"
#include "InputActionValue.h"
#include "InputCoreTypes.h"
#include "InputMappingContext.h"
#include "InputModifiers.h"

#if PLATFORM_WINDOWS
#include "Windows/WindowsHWrapper.h"
#endif

namespace
{
/** Unreal names keys by the letter printed on them. The driving keys must be at the same place under the hand on every keyboard, so ask Windows which letter is there. */
FKey KeyAt(uint32 ScanCode, const FKey& Fallback)
{
#if PLATFORM_WINDOWS
	const uint32 Letter = ::MapVirtualKeyW(ScanCode, MAPVK_VSC_TO_VK);
	if (Letter >= 'A' && Letter <= 'Z') return FKey(FName(*FString::Chr(static_cast<TCHAR>(Letter))));
#endif
	return Fallback;
}
} // namespace

void UCornicheInput::Bind(ECornicheAction Which, const FKey& Key, bool bNegative)
{
	FEnhancedActionKeyMapping& Mapping = Map->MapKey(Action(Which), Key);
	if (bNegative) Mapping.Modifiers.Add(NewObject<UInputModifierNegate>(Map));
}

void UCornicheInput::Build()
{
	using enum ECornicheAction;
	Map = NewObject<UInputMappingContext>(this);
	Actions.Reset();
	for (int32 i = 0; i < static_cast<int32>(Count); ++i)
	{
		const ECornicheAction Which = static_cast<ECornicheAction>(i);
		UInputAction* Made = NewObject<UInputAction>(this);
		Made->ValueType = IsPressed(Which) || Which == LookBack ? EInputActionValueType::Boolean : EInputActionValueType::Axis1D;
		// Left and right held together cancel out.
		if (Which == KeySteer || Which == Zoom) Made->AccumulationBehavior = EInputActionAccumulationBehavior::Cumulative;
		Actions.Add(Made);
	}

	const FKey W = KeyAt(0x11, EKeys::W), A = KeyAt(0x1E, EKeys::A), S = KeyAt(0x1F, EKeys::S), D = KeyAt(0x20, EKeys::D), Q = KeyAt(0x10, EKeys::Q), E = KeyAt(0x12, EKeys::E);
	Bind(KeyThrottle, W);
	Bind(KeyThrottle, EKeys::Up);
	Bind(KeyBrake, S);
	Bind(KeyBrake, EKeys::Down);
	Bind(KeySteer, A);
	Bind(KeySteer, EKeys::Left);
	Bind(KeySteer, D, true);
	Bind(KeySteer, EKeys::Right, true);
	Bind(Handbrake, EKeys::SpaceBar);
	Bind(ShiftUp, E);
	Bind(ShiftDown, Q);
	Bind(NextView, EKeys::C);
	Bind(NextView, EKeys::Tab);
	Bind(LookBack, EKeys::B);
	Bind(Reset, EKeys::BackSpace);
	Bind(NextCar, EKeys::V);
	Bind(Mode, EKeys::M);
	Bind(Manual, EKeys::X);
	Bind(Stability, EKeys::O);
	Bind(Autopilot, EKeys::P);
	Bind(HighBeam, EKeys::J);
	Bind(IndicateLeft, EKeys::One);
	Bind(Hazard, EKeys::Two);
	Bind(IndicateRight, EKeys::Three);
	Bind(NextProfile, EKeys::G);
	Bind(Data, EKeys::H);
	Bind(Quit, EKeys::Escape);
	Bind(MouseX, EKeys::MouseX);
	Bind(MouseY, EKeys::MouseY);
	Bind(Zoom, EKeys::MouseScrollUp, true);
	Bind(Zoom, EKeys::MouseScrollDown);

	Bind(PadThrottle, EKeys::Gamepad_RightTriggerAxis);
	Bind(PadBrake, EKeys::Gamepad_LeftTriggerAxis);
	Bind(PadSteer, EKeys::Gamepad_LeftX, true);
	Bind(StickX, EKeys::Gamepad_RightX);
	Bind(StickY, EKeys::Gamepad_RightY);
	Bind(Handbrake, EKeys::Gamepad_FaceButton_Left);
	Bind(ShiftUp, EKeys::Gamepad_RightShoulder);
	Bind(ShiftDown, EKeys::Gamepad_LeftShoulder);
	Bind(NextView, EKeys::Gamepad_FaceButton_Top);
	Bind(LookBack, EKeys::Gamepad_RightThumbstick);
	Bind(Mode, EKeys::Gamepad_FaceButton_Right);
	Bind(Stability, EKeys::Gamepad_DPad_Down);
	Bind(HighBeam, EKeys::Gamepad_DPad_Up);
	Bind(IndicateLeft, EKeys::Gamepad_DPad_Left);
	Bind(IndicateRight, EKeys::Gamepad_DPad_Right);
	Bind(Reset, EKeys::Gamepad_Special_Left);
}

double UCornicheInput::Value(const UEnhancedInputComponent& Component, ECornicheAction Which) const { return Component.GetBoundActionValue(Action(Which)).Get<FInputActionValue::Axis1D>(); }
