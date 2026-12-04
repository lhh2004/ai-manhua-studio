
export const PRESET_MAP = {
  prompt: '9.inputs.text',
  prompt2: '15.inputs.text',
  negative: '10.inputs.text',
  seed: '12.inputs.seed',
  image: '5.inputs.image',
  image2: '6.inputs.image',
  width: '17.inputs.width',
  height: '17.inputs.height',
};

export const PRESET_FILES = {
  checkpoint: 'Counterfeit-V3.0_fix_fp16.safetensors',
  clipVision: 'clip_vision_vit_h.safetensors',
  faceAdapter: 'ip-adapter-plus-face_sd15.safetensors',
  styleAdapter: 'ip-adapter_sd15.safetensors',
  placeholder: 'manju_placeholder.png',
};

export function buildPresetWorkflow(opts = {}) {
  const f = { ...PRESET_FILES, ...(opts.files || {}) };
  const faceWeight = Number(opts.faceWeight ?? 0.5);
  const styleWeight = Number(opts.styleWeight ?? 0.6);
  const steps = Math.floor(Number(opts.steps ?? 24));
  const cfg = Number(opts.cfg ?? 7.0);
  const baseW = Math.floor(Number(opts.baseWidth ?? 640));
  const baseH = Math.floor(Number(opts.baseHeight ?? 1152));
  const outW = Math.floor(Number(opts.width ?? 1080));
  const outH = Math.floor(Number(opts.height ?? 1920));

  return {
    '1': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: f.checkpoint } },
    '2': { class_type: 'CLIPVisionLoader', inputs: { clip_name: f.clipVision } },
    '3': { class_type: 'IPAdapterModelLoader', inputs: { ipadapter_file: f.faceAdapter } },
    '4': { class_type: 'IPAdapterModelLoader', inputs: { ipadapter_file: f.styleAdapter } },
    '5': { class_type: 'LoadImage', inputs: { image: f.placeholder } },
    '6': { class_type: 'LoadImage', inputs: { image: f.placeholder } },
    '7': {
      class_type: 'IPAdapterAdvanced',
      inputs: {
        model: ['1', 0], ipadapter: ['3', 0], image: ['5', 0], clip_vision: ['2', 0],
        weight: faceWeight, weight_type: 'linear', combine_embeds: 'concat',
        start_at: 0, end_at: 1, embeds_scaling: 'V only',
      },
    },
    '8': {
      class_type: 'IPAdapterAdvanced',
      inputs: {
        model: ['7', 0], ipadapter: ['4', 0], image: ['6', 0], clip_vision: ['2', 0],
        weight: styleWeight, weight_type: 'linear', combine_embeds: 'concat',
        start_at: 0, end_at: 1, embeds_scaling: 'V only',
      },
    },
    '9': { class_type: 'CLIPTextEncode', inputs: { text: '', clip: ['1', 1] } },
    '15': { class_type: 'CLIPTextEncode', inputs: { text: '', clip: ['1', 1] } },
    '16': { class_type: 'ConditioningConcat', inputs: { conditioning_to: ['9', 0], conditioning_from: ['15', 0] } },
    '10': { class_type: 'CLIPTextEncode', inputs: { text: '', clip: ['1', 1] } },
    '11': { class_type: 'EmptyLatentImage', inputs: { width: baseW, height: baseH, batch_size: 1 } },
    '12': {
      class_type: 'KSampler',
      inputs: {
        model: ['8', 0], seed: 0, steps, cfg,
        sampler_name: 'dpmpp_2m', scheduler: 'karras',
        positive: ['16', 0], negative: ['10', 0], latent_image: ['11', 0], denoise: 1,
      },
    },
    '13': { class_type: 'VAEDecode', inputs: { samples: ['12', 0], vae: ['1', 2] } },
    '17': {
      class_type: 'ImageScale',
      inputs: { image: ['13', 0], upscale_method: 'lanczos', width: outW, height: outH, crop: 'disabled' },
    },
    '14': { class_type: 'SaveImage', inputs: { images: ['17', 0], filename_prefix: 'manju' } },
  };
}

export function splitPrompt(text, firstChars = 260) {
  const s = String(text || '');
  if (s.length <= firstChars) return [s, ''];
  const cut = s.lastIndexOf(',', firstChars);
  const pos = cut > 80 ? cut + 1 : firstChars;
  return [s.slice(0, pos).trim(), s.slice(pos).trim().slice(0, 1400)];
}
