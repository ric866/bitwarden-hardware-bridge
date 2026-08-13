#!/bin/bash

# Auto-create device nodes for ttyACM and ttyUSB devices that are bound in sysfs
# but not present in /dev (typical for Docker containers).

for devpath in /sys/class/tty/ttyACM* /sys/class/tty/ttyUSB*; do
    # Check if the glob matched actual paths
    [ -e "$devpath" ] || continue
    
    devname=$(basename "$devpath")
    
    # If the node already exists in /dev, skip
    [ -e "/dev/$devname" ] && continue
    
    # Read major:minor
    if [ -f "$devpath/dev" ]; then
        majmin=$(cat "$devpath/dev")
        major=$(echo "$majmin" | cut -d: -f1)
        minor=$(echo "$majmin" | cut -d: -f2)
        
        echo "Creating node /dev/$devname (char $major:$minor)..."
        mknod "/dev/$devname" c "$major" "$minor"
        chmod 666 "/dev/$devname"
    fi
done
