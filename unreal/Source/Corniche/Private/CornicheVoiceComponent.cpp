#include "CornicheVoiceComponent.h"

#include "Sound/SoundGenerator.h"

namespace
{
/** The rate at which the gas in the pipes is computed. The mixer converts when the device wants another one. */
constexpr int32 kVoiceRate = 48000;

class FCornicheSoundGenerator final : public ISoundGenerator
{
public:
	explicit FCornicheSoundGenerator(const FCornicheVoice& InVoice) : Voice(InVoice) {}

	virtual int32 OnGenerateAudio(float* OutAudio, int32 NumSamples) override
	{
		Voice->render(OutAudio, NumSamples / Voice->channels());
		return NumSamples;
	}
	// Short blocks: a picture lasts 800 samples at 60 per second, and the pitch must follow the engine.
	virtual int32 GetDesiredNumSamplesToRenderPerCallback() const override { return 512 * Voice->channels(); }

private:
	FCornicheVoice Voice;
};
} // namespace

UCornicheVoiceComponent::UCornicheVoiceComponent(const FObjectInitializer& ObjectInitializer) : Super(ObjectInitializer)
{
	bAutoActivate = false;
	bAlwaysPlay = true;
	bStopWhenOwnerDestroyed = true;
	bOverrideAttenuation = true;
	// The voice itself knows how sound fades, dulls and arrives late with distance. The engine places it left and right, and sends it to the reverberation of the place.
	AttenuationOverrides.bAttenuate = false;
	AttenuationOverrides.bSpatialize = true;
	AttenuationOverrides.bAttenuateWithLPF = false;
	AttenuationOverrides.bEnableOcclusion = false;
	AttenuationOverrides.bEnableReverbSend = true;
}

void UCornicheVoiceComponent::SetVoice(corniche::VoicePlace Place, ECornicheModel Model)
{
	const bool bSVJ = Model == ECornicheModel::SVJ;
	Voice = MakeShared<corniche::CarVoice, ESPMode::ThreadSafe>();
	Voice->setup(Place, bSVJ ? corniche::makeSVJEngine() : corniche::makeRS6Engine(), bSVJ ? corniche::makeSVJCabin() : corniche::makeRS6Cabin(), static_cast<float>(kVoiceRate));
	NumChannels = Voice->channels();
	bAllowSpatialization = !IsInCabin();
	AttenuationOverrides.bSpatialize = !IsInCabin();
	AttenuationOverrides.bEnableReverbSend = !IsInCabin();
}

bool UCornicheVoiceComponent::Init(int32& SampleRate)
{
	if (!Voice.IsValid()) return false;
	SampleRate = kVoiceRate;
	NumChannels = Voice->channels();
	return true;
}

ISoundGeneratorPtr UCornicheVoiceComponent::CreateSoundGenerator(const FSoundGeneratorInitParams& InParams)
{
	return Voice.IsValid() ? ISoundGeneratorPtr(MakeShared<FCornicheSoundGenerator, ESPMode::ThreadSafe>(Voice)) : nullptr;
}
