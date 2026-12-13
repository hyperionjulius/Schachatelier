$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
try {
Add-Type -AssemblyName System.Speech
Add-Type -AssemblyName System.Web.Extensions
$refs = @([System.Speech.Recognition.SpeechRecognitionEngine].Assembly.Location, [System.Web.Script.Serialization.JavaScriptSerializer].Assembly.Location, 'System.Core.dll', 'System.dll')
Add-Type -ReferencedAssemblies $refs -TypeDefinition @'
using System;
using System.Speech.Recognition;
using System.Speech.Synthesis;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

public static class AtelierAudio {
  static SpeechRecognitionEngine mic;
  static SpeechSynthesizer speaker;
  static readonly object gate = new object();
  static string output = "";
  static long echoUntil, lastPartial;
  static int speaking;
  static long Now { get { return DateTime.UtcNow.Ticks / 10000; } }
  static string Clean(string s) { return Regex.Replace(s.ToLowerInvariant(), @"[^\p{L}\d]+", " ").Trim(); }
  static void Send(object packet) {
    lock(gate) { Console.WriteLine(new JavaScriptSerializer().Serialize(packet)); Console.Out.Flush(); }
  }
  static bool Echo(string words) {
    string match = Clean(words);
    if(match.Length == 0) return true;
    if(speaking == 0 && Now > echoUntil) return false;
    return (" "+output+" ").Contains(" "+match+" ");
  }
  public static void Cut() {
    lock(gate) {
      if(speaking==0) return;
      int old=speaking; speaking=0; echoUntil=Now+350;
      speaker.SpeakAsyncCancelAll();
      Send(new { id=old, cancelled=true });
    }
  }
  public static void Start(string wave, int id) {
    if(mic != null) throw new Exception("Die Spracherkennung läuft bereits.");
    foreach(RecognizerInfo info in SpeechRecognitionEngine.InstalledRecognizers()) {
      if(info.Culture.TwoLetterISOLanguageName=="de") { mic = new SpeechRecognitionEngine(info); break; }
    }
    if(mic==null) throw new Exception("Installiere die deutsche Spracherkennung in Windows.");
    mic.EndSilenceTimeout=TimeSpan.FromMilliseconds(260);
    mic.EndSilenceTimeoutAmbiguous=TimeSpan.FromMilliseconds(480);
    mic.LoadGrammar(new DictationGrammar());
    mic.SpeechHypothesized += (s,e) => {
      if(Now-lastPartial < 100 || Echo(e.Result.Text)) return;
      lastPartial=Now;
      Send(new { kind="partial", text=e.Result.Text });
    };
    mic.SpeechRecognized += (s,e) => {
      if(e.Result.Confidence < .26 || Echo(e.Result.Text)) return;
      Cut();
      Send(new { kind="final", text=e.Result.Text });
    };
    mic.SpeechRecognitionRejected += (s,e) => { if(speaking==0) Send(new { kind="unclear" }); };
    mic.RecognizeCompleted += (s,e) => {
      Send(new { kind="ended", error=e.Error==null ? "" : e.Error.Message });
    };
    if(String.IsNullOrEmpty(wave)) mic.SetInputToDefaultAudioDevice();
    else mic.SetInputToWaveFile(wave);
    mic.RecognizeAsync(RecognizeMode.Multiple);
    Send(new { id=id, streaming=true });
  }
  public static void Say(string words,int id,string wave) {
    if(speaker==null) {
      speaker = new SpeechSynthesizer();
      bool selected=false;
      foreach(InstalledVoice v in speaker.GetInstalledVoices()) {
        if(v.Enabled && v.VoiceInfo.Culture.TwoLetterISOLanguageName=="de") {
          speaker.SelectVoice(v.VoiceInfo.Name); selected=true; break;
        }
      }
      if(!selected) throw new Exception("Installiere eine deutsche Windows-Stimme.");
      speaker.Rate=1;
      if(!String.IsNullOrEmpty(wave)) speaker.SetOutputToWaveFile(wave);
    }
    Cut();
    Prompt p=new Prompt(words);
    EventHandler<SpeakCompletedEventArgs> end=null;
    end=(s,e)=>{
      if(e.Prompt!=p) return;
      speaker.SpeakCompleted-=end;
      lock(gate) {
        if(speaking!=id) return;
        speaking=0; echoUntil=Now+350;
        Send(new { id=id, spoken=!e.Cancelled, error=e.Error==null ? "" : e.Error.Message });
      }
    };
    speaker.SpeakCompleted+=end;
    lock(gate) { output=Clean(words); speaking=id; speaker.SpeakAsync(p); }
  }
  public static void DisposeAll(){
    if(mic!=null){mic.RecognizeAsyncCancel();mic.Dispose();}
    if(speaker!=null){speaker.SpeakAsyncCancelAll();speaker.Dispose();}
  }
}
'@
while ($null -ne ($line=[Console]::ReadLine())) {
  try {
    $cmd = $line | ConvertFrom-Json
    switch ($cmd.op) {
      'listen' { [AtelierAudio]::Start([string]$cmd.wave,[int]$cmd.id) }
      'speak'  { [AtelierAudio]::Say([string]$cmd.text,[int]$cmd.id,[string]$cmd.wave) }
      'cut'    { [AtelierAudio]::Cut() }
      'quit'   { break }
      default  { throw 'Unbekannter Sprachbefehl.' }
    }
    if ($cmd.op -eq 'quit') { break }
  } catch { [Console]::WriteLine((@{error=$_.Exception.Message;id=$cmd.id}|ConvertTo-Json -Compress)) }
}
[AtelierAudio]::DisposeAll()
} catch { [Console]::WriteLine((@{error=$_.Exception.Message}|ConvertTo-Json -Compress)) }
