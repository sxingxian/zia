import { requireNativeModule } from 'expo';

// modules/zia-draco: C++ on its own thread
const native = requireNativeModule<{ unpack(bin: Uint8Array, specs: number[], cx: number, cz: number): Promise<Uint8Array> }>('ZiaDraco');
export const unpack = (bin: Uint8Array, specs: number[], cx: number, cz: number) => native.unpack(bin, specs, cx, cz);
