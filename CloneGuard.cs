namespace MyDesk
{
    // An extended screen or an attempted switch consumes the current attachment.
    // A brief USB or driver reset must not reapply a mode the user changed.
    internal sealed class CloneGuard
    {
        string device;
        int missing,matching;
        bool handled;

        internal void Reset()
        {
            device=null;
            handled=false;
            missing=matching=0;
        }

        internal bool Observe(string kind,bool extended,System.Func<bool> isClone)
        {
            if(kind==null) {
                matching=0;
                if(++missing>=2)Reset();
                return false;
            }
            if(device!=kind) {
                Reset();
                device=kind;
            }
            missing=0;
            if(extended)handled=true;
            if(handled)return false;
            if(!isClone()) {
                matching=0;
                return false;
            }
            if(++matching<3)return false;
            handled=true;
            return true;
        }
    }
}
