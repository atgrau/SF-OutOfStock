Scriptname OutOfStock extends Quest
{ Applies the Vendor Resources gameplay option: vendor stock chances. }

GameplayOption Property OOS_GPO_Mode Auto Const Mandatory
; Chance of nothing (0-100) of the vanilla stock, by rarity, and its vanilla source.
GlobalVariable[] Property VanillaGates Auto Const Mandatory
GlobalVariable[] Property VanillaSources Auto Const Mandatory
; Vanilla stock with no rarity global: all or nothing.
GlobalVariable Property VanillaGateAll Auto Const Mandatory
; Chance of nothing of the reduced stock, and its value in Scarce mode.
GlobalVariable[] Property ScarceGates Auto Const Mandatory
Float[] Property ScarceChances Auto Const Mandatory

Int Property ModeVanilla = 0 AutoReadOnly
Int Property ModeScarce = 1 AutoReadOnly

Event OnQuestInit()
  Self.RegisterForRemoteEvent(Game.GetPlayer(), "OnPlayerLoadGame")
  Self.RegisterForGameplayOptionChangedEvent()
  Self.ApplyMode()
EndEvent

Event Actor.OnPlayerLoadGame(Actor akSender)
  Self.ApplyMode()
EndEvent

Event OnGameplayOptionChanged(GameplayOption[] aChangedOptions)
  Self.ApplyMode()
EndEvent

; Vendors pick up the new stock chances the next time they restock.
Function ApplyMode()
  Int mode = (OOS_GPO_Mode.GetValue() + 0.5) as Int
  Int i = 0
  While i < VanillaGates.Length
    If mode == ModeVanilla
      VanillaGates[i].SetValue(VanillaSources[i].GetValue())
    Else
      VanillaGates[i].SetValue(100.0)
    EndIf
    i += 1
  EndWhile
  If mode == ModeVanilla
    VanillaGateAll.SetValue(0.0)
  Else
    VanillaGateAll.SetValue(100.0)
  EndIf
  i = 0
  While i < ScarceGates.Length
    If mode == ModeScarce
      ScarceGates[i].SetValue(ScarceChances[i])
    Else
      ScarceGates[i].SetValue(100.0)
    EndIf
    i += 1
  EndWhile
EndFunction
