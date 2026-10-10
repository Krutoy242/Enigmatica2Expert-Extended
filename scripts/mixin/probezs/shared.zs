#modloaded probezs zenutils
#loader mixin
#priority 3000

// RMI/ZS bridge endpoint: the socket bridge (e2ee-agent) owns cmd/join
// now. Only the onKeyword declaration stays (reloadable.zs assigns the
// unknown-command stub; the disabled bracket hook in mixin.zs references
// the shape). All auto-join machinery (marker file, GUI hook, JoinTask)
// is deleted: world arrives via socket join or e2ee-world.txt.
zenClass Op {
  static onKeyword as function(string)string;
}
