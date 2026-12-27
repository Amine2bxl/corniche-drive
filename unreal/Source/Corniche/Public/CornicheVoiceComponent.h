// One voice of a car in Unreal: the core makes the samples, this component places them in space and hands them to the audio mixer.
#pragma once

#include "Components/SynthComponent.h"
#include "Corniche/CarSound.h"
#include "CornicheTypes.h"
#include "CornicheVoiceComponent.generated.h"

/** Shared with the physics thread, which feeds it, and with the audio thread, which plays it: it lives until the last of them lets go. */
using FCornicheVoice = TSharedPtr<corniche::CarVoice, ESPMode::ThreadSafe>;

UCLASS(ClassGroup = Corniche)
class CORNICHE_API UCornicheVoiceComponent : public USynthComponent
{
	GENERATED_BODY()

public:
	UCornicheVoiceComponent(const FObjectInitializer& ObjectInitializer);

	/** Before Start(). */
	void SetVoice(corniche::VoicePlace Place, ECornicheModel Model);
	const FCornicheVoice& GetVoice() const { return Voice; }
	bool IsInCabin() const { return Voice.IsValid() && Voice->channels() == 2; }

protected:
	virtual bool Init(int32& SampleRate) override;
	virtual ISoundGeneratorPtr CreateSoundGenerator(const FSoundGeneratorInitParams& InParams) override;

private:
	FCornicheVoice Voice;
};
