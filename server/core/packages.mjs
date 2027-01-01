// The exact ffmpeg builds this plugin may download.
import { OWN_FFMPEG } from './platform.mjs';

// Pinned builds from the official `imageio-ffmpeg` 0.8.2 package on PyPI. A wheel is a zip that holds one
// ffmpeg binary. The SHA-256 values are the ones PyPI publishes for each file.
const PYPI = 'https://files.pythonhosted.org/packages/';
const PACKAGES = {
  'win32-x64': ['d9/07/73b19acba7237928a8199c5526d9370b842bf51db457c4cbe835d7d2b9cd/imageio_ffmpeg-0.8.2-py3-none-win_amd64.whl', 'c5d528e1daa9c17c71d7a600c31e1a0983ca739a20dd014159b2b7431b0b1ea7', 38893844],
  'win32-arm64': ['7f/d3/577da0f5ad1f7baec1e7c2052bf6a837de4799b634754a36374348da0184/imageio_ffmpeg-0.8.2-py3-none-win_arm64.whl', 'bfff5584740caa1e84375f53d3e7dc2dd12051d5c56e3bc3611c76c6e2300c76', 37500044],
  'darwin-x64': ['9a/ba/3fec33193ac1ac28eb1a096d753955fa1db6cb09affc9eb935f3f6abbb2f/imageio_ffmpeg-0.8.2-py3-none-macosx_10_13_x86_64.whl', 'f9cbd6416cf0238f0e94167d91b3326b22d4588eeae1fd788c2e7cac9fc0c7c5', 26974745],
  'darwin-arm64': ['dc/4d/6dd3d55215c69761ffcdd5042ac761cc8b70f2777f363e0e7850336523d0/imageio_ffmpeg-0.8.2-py3-none-macosx_12_0_arm64.whl', '113f7c0b6ea4bbc67005ddb0d8b63ed27a35b01c13c79ea9c459442f627aa4f3', 22625837],
  'linux-x64': ['5d/14/3b70aad546d18016d41ab45f41046ea0ab857a9b353fdf12f3f07a7a6f15/imageio_ffmpeg-0.8.2-py3-none-manylinux_2_28_x86_64.whl', '4749aa8d7c46c0c194373e97d0dba0b8cee66cd1c4fcea84a91ac37d46f79dc1', 67998765],
  'linux-arm64': ['1f/bb/215ed2738b3bc7ecfd2021d6017fcecfdd596615ff2ee4316e04ddd34868/imageio_ffmpeg-0.8.2-py3-none-manylinux_2_28_aarch64.whl', 'adc2265a001ea60b92b11898c01e47a4d1f3ff8443d7d5992c8e907dbfe8da92', 60956994],
};

/** What would be downloaded on this computer, or undefined when there is no ready-made build for it. */
export function downloadInfo() {
  const p = PACKAGES[`${process.platform}-${process.arch}`];
  return p && { url: PYPI + p[0], sha256: p[1], bytes: p[2], mb: Math.round(p[2] / 1e6), dest: OWN_FFMPEG };
}
