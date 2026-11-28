"""Run mlx_audio.tts.generate the way the app's worker does: with a stand-in for
`sounddevice` (playback only, left out of Bobble's lean audio envs).

    python tts_run.py <mlx_audio.tts.generate args…>
"""
import runpy
import sys
import types

if "sounddevice" not in sys.modules:
    stand_in = types.ModuleType("sounddevice")

    def _no_playback(name):
        if name.startswith("__"):
            raise AttributeError(name)
        raise RuntimeError(f"sounddevice.{name}: no playback in this env")

    stand_in.__getattr__ = _no_playback
    sys.modules["sounddevice"] = stand_in

sys.argv = ["mlx_audio.tts.generate", *sys.argv[1:]]
runpy.run_module("mlx_audio.tts.generate", run_name="__main__")
