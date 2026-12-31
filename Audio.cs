using System;
using System.Runtime.InteropServices;

namespace MyDesk
{
    internal static class Audio
    {
        // Query default endpoints afresh so a headset change is reflected on the next poll.
        internal static object Read()
        {
            float level = 0;
            bool muted = false;
            bool? micMuted = null;
            if (!WithEndpoint(false, delegate(IVolume speaker)
            {
                speaker.GetMasterVolumeLevelScalar(out level);
                speaker.GetMute(out muted);
            })) return null;

            WithEndpoint(true, delegate(IVolume mic)
            {
                bool state;
                mic.GetMute(out state);
                micMuted = state;
            });
            return new { volume = (int)Math.Round(level * 100d), muted, micMuted };
        }

        internal static int CurrentVolume()
        {
            float level=0;
            if(!WithEndpoint(false,delegate(IVolume endpoint){endpoint.GetMasterVolumeLevelScalar(out level);}))
                throw new InvalidOperationException("음량을 읽지 못했습니다.");
            return (int)Math.Round(level*100d);
        }

        internal static void Apply(string action, int value)
        {
            switch (action)
            {
                case "prev": MediaKey(0xB1); return;
                case "next": MediaKey(0xB0); return;
                case "play": MediaKey(0xB3); return;
                case "volume":
                    if (value < 0 || value > 100) throw new ArgumentOutOfRangeException("value");
                    break;
                case "mute":
                case "mic":
                    break;
                default:
                    throw new ArgumentException("지원하지 않는 오디오 동작입니다.", "action");
            }

            bool ok = WithEndpoint(action == "mic", delegate(IVolume endpoint)
            {
                if (action == "volume")
                {
                    endpoint.SetMasterVolumeLevelScalar(value / 100f, IntPtr.Zero);
                }
                else
                {
                    bool before;
                    endpoint.GetMute(out before);
                    endpoint.SetMute(!before, IntPtr.Zero);
                }
            });
            if (!ok)
                throw new InvalidOperationException(action == "mic"
                    ? "기본 마이크를 제어할 수 없습니다." : "기본 출력 장치를 제어할 수 없습니다.");
        }

        private static bool WithEndpoint(bool capture, Action<IVolume> operation)
        {
            IDeviceEnumerator enumerator = null;
            IDevice device = null;
            IVolume endpoint = null;
            try
            {
                enumerator = (IDeviceEnumerator)new DeviceEnumerator();
                enumerator.GetDefaultAudioEndpoint(capture ? 1 : 0, 0, out device);
                Guid iid = typeof(IVolume).GUID;
                device.Activate(ref iid, 23, IntPtr.Zero, out endpoint);
                operation(endpoint);
                return true;
            }
            catch (COMException) { return false; }
            catch (UnauthorizedAccessException) { return false; }
            catch (InvalidCastException) { return false; }
            finally
            {
                if (endpoint != null) Marshal.ReleaseComObject(endpoint);
                if (device != null) Marshal.ReleaseComObject(device);
                if (enumerator != null) Marshal.ReleaseComObject(enumerator);
            }
        }

        private static void MediaKey(ushort key)
        {
            // INPUT_KEYBOARD, KEYEVENTF_EXTENDEDKEY. Send the down/up pair in one call.
            var down = new MediaInput { Type = 1, Key = key, Flags = 1 };
            var up = new MediaInput { Type = 1, Key = key, Flags = 3 };
            if (SendInput(2, new[] { down, up }, Marshal.SizeOf(typeof(MediaInput))) != 2)
                throw new InvalidOperationException("미디어 재생 명령을 보낼 수 없습니다.");
        }

        // Win64 INPUT union, using only the KEYBDINPUT virtual key and flags fields.
        [StructLayout(LayoutKind.Explicit, Size = 40)]
        private struct MediaInput
        {
            [FieldOffset(0)] public uint Type;
            [FieldOffset(8)] public ushort Key;
            [FieldOffset(12)] public uint Flags;
        }

        [DllImport("user32.dll")]
        private static extern uint SendInput(uint count, [In] MediaInput[] inputs, int size);

        [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
        private class DeviceEnumerator { }

        [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IDeviceEnumerator
        {
            void EnumAudioEndpoints(int flow, uint mask, out IntPtr devices);
            void GetDefaultAudioEndpoint(int flow, int role, out IDevice device);
        }

        [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IDevice
        {
            void Activate(ref Guid iid, uint context, IntPtr activationParameters, out IVolume endpoint);
        }

        // IAudioEndpointVolume method order up to GetMute. COM errors are raised as exceptions.
        [ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IVolume
        {
            void RegisterControlChangeNotify(IntPtr callback);
            void UnregisterControlChangeNotify(IntPtr callback);
            void GetChannelCount(out uint count);
            void SetMasterVolumeLevel(float decibels, IntPtr context);
            void SetMasterVolumeLevelScalar(float level, IntPtr context);
            void GetMasterVolumeLevel(out float decibels);
            void GetMasterVolumeLevelScalar(out float level);
            void SetChannelVolumeLevel(uint channel, float decibels, IntPtr context);
            void SetChannelVolumeLevelScalar(uint channel, float level, IntPtr context);
            void GetChannelVolumeLevel(uint channel, out float decibels);
            void GetChannelVolumeLevelScalar(uint channel, out float level);
            void SetMute([MarshalAs(UnmanagedType.Bool)] bool muted, IntPtr context);
            void GetMute([MarshalAs(UnmanagedType.Bool)] out bool muted);
        }
    }
}
